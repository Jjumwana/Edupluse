import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Webhook,
  Zap,
} from 'lucide-react';
import {
  authenticatedApiFetch,
  FIRESTORE_DATABASE_ID,
  FIRESTORE_TRANSPORT_MODE,
  testFirestoreConnection,
} from '../../lib/firebase';
import {
  formatBusinessMoney,
  logAuditEvent,
  recordErpSyncJob,
  recordWebhookDelivery,
  subscribeListenerHealth,
} from '../../lib/firestoreService';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import {
  CampusSupportTicket,
  ErpConnectorRecord,
  ErpSyncJobRecord,
  ExternalApiKeyRecord,
  FeeInvoice,
  ListenerHealthRecord,
  PartnerLicenseRecord,
  PortalTab,
  School,
  UserProfile,
  WebhookDeliveryRecord,
  WebhookEndpointRecord,
} from '../../types/academic';

interface ManagerSlaAndSandboxPanelProps {
  user: UserProfile;
  palette: RolePalette;
  notify: (message: string, kind?: ToastKind) => void;
  schools: School[];
  partnerLicenses: PartnerLicenseRecord[];
  apiKeys: ExternalApiKeyRecord[];
  webhookEndpoints: WebhookEndpointRecord[];
  webhookDeliveries: WebhookDeliveryRecord[];
  erpConnectors: ErpConnectorRecord[];
  erpSyncJobs: ErpSyncJobRecord[];
  feeInvoices: FeeInvoice[];
  supportTickets: CampusSupportTicket[];
  onNavigateTab?: (tab: PortalTab) => void;
}

type PanelMode = 'sla_monitor' | 'sandbox';
type SandboxTool = 'webhook' | 'erp' | 'api_readiness';
type ErpTargetEntity = 'USERS' | 'SCHOOLS' | 'INVOICES' | 'CLASSES';

const ERP_PRESETS: Record<ErpTargetEntity, string> = {
  USERS: JSON.stringify(
    [
      {
        email: 'faculty.probe@hopehaven.edu',
        displayName: 'Grace Uwimana',
        role: 'TEACHER',
        department: 'STEM',
      },
    ],
    null,
    2
  ),
  SCHOOLS: JSON.stringify(
    [
      {
        name: 'Kigali STEM Academy',
        domain: 'kigalistems.edu.rw',
        code: 'KSA',
        country: 'Rwanda',
      },
    ],
    null,
    2
  ),
  INVOICES: JSON.stringify(
    [
      {
        parentEmail: 'parent.probe@example.com',
        studentName: 'Samuel Mugisha',
        title: 'Term 2 Tuition Fee',
        currency: 'RWF',
        amountDue: 150000,
      },
    ],
    null,
    2
  ),
  CLASSES: JSON.stringify(
    [
      {
        name: 'Senior 5 Physics Lab',
        gradeLevel: 'S5',
        subject: 'Physics',
      },
    ],
    null,
    2
  ),
};

export const ManagerSlaAndSandboxPanel: React.FC<ManagerSlaAndSandboxPanelProps> = ({
  user,
  palette,
  notify,
  schools,
  partnerLicenses,
  apiKeys,
  webhookEndpoints,
  webhookDeliveries,
  erpConnectors,
  erpSyncJobs,
  feeInvoices,
  supportTickets,
  onNavigateTab,
}) => {
  const [panelMode, setPanelMode] = useState<PanelMode>('sla_monitor');
  const [sandboxTool, setSandboxTool] = useState<SandboxTool>('webhook');
  const [listenerHealth, setListenerHealth] = useState<ListenerHealthRecord[]>([]);

  // Diagnostic state
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagReport, setDiagReport] = useState<{
    checkedAt: string;
    apiLatencyMs: number;
    firestoreLatencyMs: number;
    serverOk: boolean;
    firestoreOk: boolean;
    liveListeners: number;
    errorListeners: number;
    aiConfigured: boolean;
    sandboxCheckoutReady: boolean;
    runtimeApiKeysCount: number;
    firestoreDatabaseId: string;
    transportMode: string;
  } | null>(null);

  // Webhook sandbox state
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>('');
  const [customWebhookUrl, setCustomWebhookUrl] = useState('https://httpbin.org/post');
  const [webhookEvent, setWebhookEvent] = useState('business.test_ping');
  const [webhookPayloadJson, setWebhookPayloadJson] = useState(
    JSON.stringify(
      {
        source: 'edupulse-manager-sandbox',
        campus: 'GLOBAL_NETWORK',
        timestamp: new Date().toISOString(),
      },
      null,
      2
    )
  );
  const [recordSandboxLog, setRecordSandboxLog] = useState(true);

  // ERP sandbox state
  const [erpSchoolId, setErpSchoolId] = useState<string>('ALL_CAMPUSES');
  const [erpTarget, setErpTarget] = useState<ErpTargetEntity>('USERS');
  const [erpMode, setErpMode] = useState<'DRY_RUN' | 'LIVE'>('DRY_RUN');
  const [erpPayloadText, setErpPayloadText] = useState<string>(ERP_PRESETS.USERS);

  // Sandbox execution result
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<{
    tool: SandboxTool;
    ok: boolean;
    status: number;
    latencyMs: number;
    executedAt: string;
    summary: string;
    rawJson: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeListenerHealth(setListenerHealth);
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!selectedEndpointId && webhookEndpoints.length > 0) {
      setSelectedEndpointId(webhookEndpoints[0].id);
    }
  }, [webhookEndpoints, selectedEndpointId]);

  const slaMetrics = useMemo(() => {
    const liveListeners = listenerHealth.filter((r) => r.status === 'LIVE').length;
    const errorListeners = listenerHealth.filter((r) => r.status === 'ERROR').length;
    const totalListeners = listenerHealth.length;

    const webhookTotal = webhookDeliveries.length;
    const webhookOk = webhookDeliveries.filter((d) => d.success).length;
    const webhookSuccessRate = webhookTotal > 0 ? Math.round((webhookOk / webhookTotal) * 1000) / 10 : null;
    const avgWebhookLatency =
      webhookTotal > 0
        ? Math.round(
            webhookDeliveries.reduce((acc, d) => acc + (Number(d.latencyMs) || 0), 0) / webhookTotal
          )
        : null;

    const erpTotal = erpSyncJobs.length;
    const erpOk = erpSyncJobs.filter((j) => j.status === 'SUCCESS').length;
    const erpSuccessRate = erpTotal > 0 ? Math.round((erpOk / erpTotal) * 1000) / 10 : null;

    const openTickets = supportTickets.filter((t) => t.status !== 'RESOLVED').length;
    const resolvedTickets = supportTickets.filter((t) => t.status === 'RESOLVED').length;

    const paidInvoices = feeInvoices.filter((f) => f.status === 'PAID');
    const totalInvoicedRwf = feeInvoices.reduce((acc, f) => {
      const amt = Number(f.amountDue || 0);
      return acc + (f.currency === 'USD' ? amt * 1380 : amt);
    }, 0);
    const totalPaidRwf = paidInvoices.reduce((acc, f) => {
      const amt = Number(f.amountPaid || f.amountDue || 0);
      return acc + (f.currency === 'USD' ? amt * 1380 : amt);
    }, 0);
    const feeCollectionPct =
      totalInvoicedRwf > 0 ? Math.round((totalPaidRwf / totalInvoicedRwf) * 100) : null;

    const targetSlas = schools
      .map((s) => Number(s.slaTargetPercent))
      .filter((n) => Number.isFinite(n) && n > 0);
    const networkSlaTarget =
      targetSlas.length > 0
        ? Math.round((targetSlas.reduce((a, b) => a + b, 0) / targetSlas.length) * 10) / 10
        : 99.9;

    const activeSubscriptions = partnerLicenses.filter(
      (l) => l.status === 'ACTIVE' || l.status === 'TRIAL'
    ).length;

    return {
      liveListeners,
      errorListeners,
      totalListeners,
      webhookTotal,
      webhookOk,
      webhookSuccessRate,
      avgWebhookLatency,
      erpTotal,
      erpOk,
      erpSuccessRate,
      openTickets,
      resolvedTickets,
      feeCollectionPct,
      totalPaidRwf,
      networkSlaTarget,
      activeSubscriptions,
    };
  }, [
    listenerHealth,
    webhookDeliveries,
    erpSyncJobs,
    supportTickets,
    feeInvoices,
    schools,
    partnerLicenses,
  ]);

  const handleRunDiagnostics = async () => {
    setDiagBusy(true);
    try {
      const apiStart = performance.now();
      const readinessResp = await authenticatedApiFetch('/api/business/readiness-check', {
        method: 'GET',
      });
      const readinessData = (await readinessResp.json().catch(() => ({}))) as {
        ok?: boolean;
        aiConfigured?: boolean;
        sandboxCheckoutReady?: boolean;
        runtimeApiKeysCount?: number;
      };
      const apiLatencyMs = Math.max(1, Math.round(performance.now() - apiStart));

      const fsStart = performance.now();
      const conn = await testFirestoreConnection();
      const firestoreOk = conn.ok;
      const firestoreLatencyMs = Math.max(1, Math.round(performance.now() - fsStart));

      const liveListeners = listenerHealth.filter((r) => r.status === 'LIVE').length;
      const errorListeners = listenerHealth.filter((r) => r.status === 'ERROR').length;

      setDiagReport({
        checkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        apiLatencyMs,
        firestoreLatencyMs,
        serverOk: readinessResp.ok && Boolean(readinessData.ok),
        firestoreOk,
        liveListeners,
        errorListeners,
        aiConfigured: Boolean(readinessData.aiConfigured),
        sandboxCheckoutReady: Boolean(readinessData.sandboxCheckoutReady),
        runtimeApiKeysCount: Number(readinessData.runtimeApiKeysCount || 0),
        firestoreDatabaseId: FIRESTORE_DATABASE_ID,
        transportMode: FIRESTORE_TRANSPORT_MODE,
      });

      notify('Full SLA & Firestore connectivity check complete.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to run system diagnostic.', 'error');
    } finally {
      setDiagBusy(false);
    }
  };

  const handleDispatchWebhookSandbox = async () => {
    const selectedEp = webhookEndpoints.find((w) => w.id === selectedEndpointId) || null;
    const targetUrl = (selectedEp?.url || customWebhookUrl).trim();
    if (!targetUrl.toLowerCase().startsWith('https://')) {
      notify('Webhook destination must start with https://', 'error');
      return;
    }

    let parsedPayload: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(webhookPayloadJson);
      if (candidate && typeof candidate === 'object') {
        parsedPayload = candidate as Record<string, unknown>;
      }
    } catch {
      notify('Webhook payload must be valid JSON.', 'error');
      return;
    }

    setSandboxBusy(true);
    const t0 = performance.now();
    try {
      const resp = await authenticatedApiFetch('/api/business/webhooks/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl,
          eventType: webhookEvent,
          secretHash: selectedEp?.secretHash || '',
          payload: parsedPayload,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        httpStatus?: number;
        success?: boolean;
        latencyMs?: number;
        signatureHeader?: string;
        responseSnippet?: string;
        error?: string;
      };
      const roundTripMs = Math.max(1, Math.round(performance.now() - t0));

      if (recordSandboxLog && selectedEp) {
        await recordWebhookDelivery(user, {
          endpointId: selectedEp.id,
          endpointLabel: selectedEp.label,
          eventType: webhookEvent,
          httpStatus: Number(data.httpStatus || resp.status || 0),
          success: Boolean(data.success),
          latencyMs: Number(data.latencyMs || roundTripMs),
          signatureHeader: data.signatureHeader || 'sandbox',
          responseSnippet: data.responseSnippet || data.error || `HTTP ${resp.status}`,
          previousFailureCount: selectedEp.failureCount,
        }).catch(() => {});
      }

      setSandboxResult({
        tool: 'webhook',
        ok: Boolean(resp.ok && data.success),
        status: Number(data.httpStatus || resp.status),
        latencyMs: Number(data.latencyMs || roundTripMs),
        executedAt: new Date().toLocaleTimeString(),
        summary: data.success
          ? `Signed webhook delivered cleanly (${data.httpStatus || resp.status}) in ${data.latencyMs || roundTripMs}ms.`
          : data.error || data.responseSnippet || `Delivery returned status ${data.httpStatus || resp.status}.`,
        rawJson: JSON.stringify(data, null, 2),
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'WEBHOOK_SANDBOX_DISPATCH',
        targetCollection: 'webhookEndpoints',
        targetId: selectedEp?.id || targetUrl,
        details: `Event ${webhookEvent}`,
      }).catch(() => {});
      notify(data.success ? 'Webhook dispatched successfully.' : 'Webhook test finished with non-2xx status.', data.success ? 'success' : 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Webhook sandbox dispatch failed.', 'error');
    } finally {
      setSandboxBusy(false);
    }
  };

  const handleRunErpSandbox = async () => {
    setSandboxBusy(true);
    const t0 = performance.now();
    try {
      const resp = await authenticatedApiFetch('/api/erp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: erpSchoolId === 'ALL_CAMPUSES' ? '' : erpSchoolId,
          targetEntity: erpTarget,
          mode: erpMode,
          payloadText: erpPayloadText,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        validatedCount?: number;
        errorCount?: number;
        errors?: string[];
        normalizedRecords?: Array<Record<string, unknown>>;
        error?: string;
      };
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));

      const matchedConnector = erpConnectors.find(
        (c) => erpSchoolId === 'ALL_CAMPUSES' || c.schoolId === erpSchoolId
      );
      if (recordSandboxLog && matchedConnector) {
        const validCount = Number(data.validatedCount || 0);
        const errCount = Number(data.errorCount || 0);
        await recordErpSyncJob(user, {
          connectorId: matchedConnector.id,
          connectorName: matchedConnector.name,
          provider: matchedConnector.provider,
          mode: erpMode === 'LIVE' ? 'LIVE_COMMIT' : 'DRY_RUN',
          targetEntity: erpTarget,
          totalRows: validCount + errCount,
          processedRows: validCount,
          skippedRows: errCount,
          status: !resp.ok ? 'FAILED' : errCount > 0 ? 'PARTIAL' : 'SUCCESS',
          summary: data.error || `Sandbox ${erpMode}: ${validCount} valid, ${errCount} error(s).`,
        }).catch(() => {});
      }

      setSandboxResult({
        tool: 'erp',
        ok: resp.ok && Number(data.errorCount || 0) === 0,
        status: resp.status,
        latencyMs,
        executedAt: new Date().toLocaleTimeString(),
        summary: resp.ok
          ? `Validated ${data.validatedCount || 0} ${erpTarget} record(s) · ${data.errorCount || 0} schema error(s).`
          : data.error || `ERP probe failed (HTTP ${resp.status}).`,
        rawJson: JSON.stringify(data, null, 2),
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'ERP_SANDBOX_PROBE',
        targetCollection: 'erpSyncJobs',
        targetId: erpTarget,
        details: `Sandbox ${erpMode} (${erpSchoolId})`,
      }).catch(() => {});
      notify(resp.ok ? `ERP ${erpMode} completed cleanly.` : data.error || 'ERP probe returned an error.', resp.ok ? 'success' : 'error');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'ERP probe failed.', 'error');
    } finally {
      setSandboxBusy(false);
    }
  };

  const handleApiRuntimeProbe = async (action: 'health' | 'readiness' | 'sync_runtime') => {
    setSandboxBusy(true);
    const t0 = performance.now();
    try {
      let resp: Response;
      if (action === 'sync_runtime') {
        resp = await authenticatedApiFetch('/api/business/sync-runtime', {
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
              lastUsedAt: k.lastUsedAt,
            })),
            licenses: partnerLicenses,
            invoices: feeInvoices,
          }),
        });
      } else if (action === 'readiness') {
        resp = await authenticatedApiFetch('/api/business/readiness-check', { method: 'GET' });
      } else {
        resp = await authenticatedApiFetch('/api/health', { method: 'GET' });
      }
      const data = await resp.json().catch(() => ({}));
      const latencyMs = Math.max(1, Math.round(performance.now() - t0));

      setSandboxResult({
        tool: 'api_readiness',
        ok: resp.ok,
        status: resp.status,
        latencyMs,
        executedAt: new Date().toLocaleTimeString(),
        summary: `${action.toUpperCase()} returned HTTP ${resp.status} in ${latencyMs}ms.`,
        rawJson: JSON.stringify(data, null, 2),
      });
      notify(`API probe (${action}) completed in ${latencyMs}ms.`, resp.ok ? 'success' : 'error');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'API probe failed.', 'error');
    } finally {
      setSandboxBusy(false);
    }
  };

  return (
    <section
      aria-label="Executive SLA monitor and API sandbox"
      className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className={`h-4 w-4 shrink-0 ${palette.primaryText}`} />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Executive SLA Monitor &amp; Integration Test Sandbox
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Real-time Firestore listener telemetry, institutional SLA metrics, and live Webhook/ERP/API diagnostics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setPanelMode('sla_monitor')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                panelMode === 'sla_monitor'
                  ? `${palette.primaryBg} text-white`
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>SLA &amp; Listener Health</span>
            </button>
            <button
              type="button"
              onClick={() => setPanelMode('sandbox')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                panelMode === 'sandbox'
                  ? `${palette.primaryBg} text-white`
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Live API &amp; ERP Sandbox</span>
            </button>
          </div>

          <button
            type="button"
            disabled={diagBusy}
            onClick={handleRunDiagnostics}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${diagBusy ? 'animate-spin' : ''}`} />
            <span>{diagBusy ? 'Checking...' : 'Run System Diagnostic'}</span>
          </button>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('integrated_schools')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Schools Hub</span>
            </button>
          )}
        </div>
      </div>

      {/* Diagnostic Run Banner (if checked) */}
      {diagReport && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-4 text-slate-700 dark:text-slate-200">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2
                className={`h-3.5 w-3.5 ${
                  diagReport.serverOk && diagReport.firestoreOk ? 'text-emerald-600' : 'text-amber-600'
                }`}
              />
              Checked {diagReport.checkedAt}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              API {diagReport.serverOk ? 'OK' : 'DEGRADED'} ({diagReport.apiLatencyMs}ms) · Firestore{' '}
              {diagReport.firestoreOk ? 'OK' : 'CHECK_OFFLINE'} ({diagReport.firestoreLatencyMs}ms)
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              Transport: {diagReport.transportMode} · Listeners: {diagReport.liveListeners} LIVE /{' '}
              {diagReport.errorListeners} ERR · Keys: {diagReport.runtimeApiKeysCount}
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            DB: {diagReport.firestoreDatabaseId} · AI: {diagReport.aiConfigured ? 'Ready' : 'Not configured'} · Checkout:{' '}
            {diagReport.sandboxCheckoutReady ? 'Ready' : 'Pending'}
          </span>
        </div>
      )}

      {panelMode === 'sla_monitor' ? (
        <div className="space-y-5 p-5">
          {/* 4-column SLA KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Firestore Streams
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                {slaMetrics.liveListeners} / {slaMetrics.totalListeners}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {slaMetrics.errorListeners === 0
                  ? 'Zero listener errors active'
                  : `${slaMetrics.errorListeners} listener exception(s)`}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Webhook Delivery vs SLA ({slaMetrics.networkSlaTarget}%)
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                {slaMetrics.webhookSuccessRate !== null ? `${slaMetrics.webhookSuccessRate}%` : '—'}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {slaMetrics.webhookTotal} delivery logs
                {slaMetrics.avgWebhookLatency !== null ? ` · ${slaMetrics.avgWebhookLatency}ms avg` : ''}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                ERP Sync Reliability
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                {slaMetrics.erpSuccessRate !== null ? `${slaMetrics.erpSuccessRate}%` : '—'}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {erpConnectors.length} connectors · {slaMetrics.erpTotal} job runs
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Support &amp; RWF Billing Health
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                {slaMetrics.openTickets} Open
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {slaMetrics.activeSubscriptions} paid/trial plans ·{' '}
                {formatBusinessMoney(slaMetrics.totalPaidRwf, 'RWF')} settled
              </div>
            </div>
          </div>

          {/* Live Listener Health Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Database className="h-3.5 w-3.5 text-slate-500" />
                <span>Real-Time Firestore Collection Listener Registry</span>
              </div>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {listenerHealth.length} monitored streams
              </span>
            </div>
            {listenerHealth.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Initializing collection telemetry listeners...
              </div>
            ) : (
              <div className="max-h-64 overflow-x-auto overflow-y-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2">Collection</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2 text-right">Records</th>
                      <th className="px-4 py-2">Last Sync</th>
                      <th className="px-4 py-2">Diagnostics</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {listenerHealth.map((row) => (
                      <tr key={row.collection} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {row.collection}
                        </td>
                        <td className="px-4 py-2 font-mono text-[11px] font-bold">
                          <span
                            className={
                              row.status === 'LIVE'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : row.status === 'ERROR'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.docCount}
                        </td>
                        <td className="px-4 py-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {row.lastEventAt ? new Date(row.lastEventAt).toLocaleTimeString() : '—'}
                        </td>
                        <td className="max-w-xs truncate px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {row.lastError || 'Clean stream · zero errors'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4 p-5">
          {/* Sandbox Sub-Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSandboxTool('webhook')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  sandboxTool === 'webhook'
                    ? `${palette.primaryBg} border-transparent text-white`
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Webhook className="h-3.5 w-3.5" />
                <span>Webhook Dispatch</span>
              </button>
              <button
                type="button"
                onClick={() => setSandboxTool('erp')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  sandboxTool === 'erp'
                    ? `${palette.primaryBg} border-transparent text-white`
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                <span>ERP Roster &amp; Fee Sync</span>
              </button>
              <button
                type="button"
                onClick={() => setSandboxTool('api_readiness')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  sandboxTool === 'api_readiness'
                    ? `${palette.primaryBg} border-transparent text-white`
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Server className="h-3.5 w-3.5" />
                <span>REST API &amp; Runtime Sync</span>
              </button>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={recordSandboxLog}
                onChange={(e) => setRecordSandboxLog(e.target.checked)}
              />
              <span>Log sandbox run to Firestore history</span>
            </label>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {/* Left Control Form */}
            <div className="space-y-3 lg:col-span-6">
              {sandboxTool === 'webhook' && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Registered Endpoint
                      </label>
                      <select
                        value={selectedEndpointId}
                        onChange={(e) => setSelectedEndpointId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">Custom HTTPS URL below</option>
                        {webhookEndpoints.map((ep) => (
                          <option key={ep.id} value={ep.id}>
                            {ep.label} ({ep.active ? 'ACTIVE' : 'PAUSED'})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Event Type
                      </label>
                      <select
                        value={webhookEvent}
                        onChange={(e) => setWebhookEvent(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="business.test_ping">business.test_ping</option>
                        <option value="school.onboarded">school.onboarded</option>
                        <option value="license.updated">license.updated</option>
                        <option value="invoice.paid">invoice.paid</option>
                        <option value="erp.sync_completed">erp.sync_completed</option>
                      </select>
                    </div>
                  </div>
                  {!selectedEndpointId && (
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Custom Webhook URL (HTTPS required)
                      </label>
                      <input
                        value={customWebhookUrl}
                        onChange={(e) => setCustomWebhookUrl(e.target.value)}
                        placeholder="https://example.org/webhooks/edupulse"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      JSON Event Payload
                    </label>
                    <textarea
                      rows={5}
                      value={webhookPayloadJson}
                      onChange={(e) => setWebhookPayloadJson(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={sandboxBusy}
                    onClick={handleDispatchWebhookSandbox}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{sandboxBusy ? 'Dispatching...' : 'Dispatch Signed Webhook'}</span>
                  </button>
                </>
              )}

              {sandboxTool === 'erp' && (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Campus Scope
                      </label>
                      <select
                        value={erpSchoolId}
                        onChange={(e) => setErpSchoolId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="ALL_CAMPUSES">Global Network</option>
                        {schools.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Entity Schema
                      </label>
                      <select
                        value={erpTarget}
                        onChange={(e) => {
                          const next = e.target.value as ErpTargetEntity;
                          setErpTarget(next);
                          setErpPayloadText(ERP_PRESETS[next]);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="USERS">USERS</option>
                        <option value="SCHOOLS">SCHOOLS</option>
                        <option value="INVOICES">INVOICES</option>
                        <option value="CLASSES">CLASSES</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Execution Mode
                      </label>
                      <select
                        value={erpMode}
                        onChange={(e) => setErpMode(e.target.value as 'DRY_RUN' | 'LIVE')}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="DRY_RUN">DRY_RUN (Validate Only)</option>
                        <option value="LIVE">LIVE (Commit Pipeline)</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      JSON Array or CSV Batch Payload
                    </label>
                    <textarea
                      rows={6}
                      value={erpPayloadText}
                      onChange={(e) => setErpPayloadText(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={sandboxBusy}
                    onClick={handleRunErpSandbox}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>{sandboxBusy ? 'Running ERP Sync...' : `Run ERP ${erpMode}`}</span>
                  </button>
                </>
              )}

              {sandboxTool === 'api_readiness' && (
                <div className="space-y-3 rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Gateway Runtime Synchronization &amp; Health Endpoints
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    Push {apiKeys.length} API keys, {partnerLicenses.length} partner licenses, and {feeInvoices.length} invoices to the Express runtime registry or probe health/readiness endpoints directly.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={sandboxBusy}
                      onClick={() => handleApiRuntimeProbe('sync_runtime')}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Sync Runtime Catalog</span>
                    </button>
                    <button
                      type="button"
                      disabled={sandboxBusy}
                      onClick={() => handleApiRuntimeProbe('readiness')}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>GET /api/business/readiness-check</span>
                    </button>
                    <button
                      type="button"
                      disabled={sandboxBusy}
                      onClick={() => handleApiRuntimeProbe('health')}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Activity className="h-3.5 w-3.5" />
                      <span>GET /api/health</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Response Inspector */}
            <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-950 p-4 text-xs text-slate-100 lg:col-span-6 dark:border-slate-800">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Live Response Output
                </span>
                {sandboxResult && (
                  <span className="font-mono text-[11px] tabular-nums text-emerald-400">
                    HTTP {sandboxResult.status} · {sandboxResult.latencyMs}ms · {sandboxResult.executedAt}
                  </span>
                )}
              </div>
              {sandboxResult ? (
                <>
                  <div
                    className={`mt-2.5 rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                      sandboxResult.ok
                        ? 'border-emerald-800/70 bg-emerald-950/50 text-emerald-300'
                        : 'border-rose-800/70 bg-rose-950/50 text-rose-300'
                    }`}
                  >
                    {sandboxResult.summary}
                  </div>
                  <pre className="mt-3 max-h-60 flex-1 overflow-auto font-mono text-[11px] leading-relaxed text-slate-200">
                    {sandboxResult.rawJson}
                  </pre>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-slate-500">
                  <Terminal className="mb-2 h-6 w-6 opacity-60" />
                  <p>Execute a Webhook dispatch, ERP sync, or API runtime probe to inspect live output.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
