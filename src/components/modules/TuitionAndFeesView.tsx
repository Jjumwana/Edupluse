import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Plus,
  Printer,
  Receipt,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { authenticatedApiFetch } from '../../lib/firebase';
import {
  createFeeInvoice,
  createRecord,
  deleteFeeInvoice,
  markInvoiceGatewayCheckout,
  recordFeePayment,
  settleFeeInvoiceWithGateway,
  submitFeePaymentReference,
} from '../../lib/firestoreService';
import { enqueueOfflineMutation } from '../../lib/offlineSyncEngine';
import { toSafeExternalUrl } from '../../lib/urlSafety';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  BusinessSetupConfig,
  CampusEntitlements,
  FeeInvoice,
  FeeInvoiceCategory,
  FeeInvoiceStatus,
  ParentLinkedStudentSummary,
  PaymentGatewayProvider,
  School,
  UserProfile,
} from '../../types/academic';
import { IllustratedEmptyState, TabHeroBanner } from '../MemphisIllustration';
import { PaidFeaturePreviewGate } from '../PaidFeaturePreviewGate';

const FEE_CATEGORIES: Array<{ id: FeeInvoiceCategory; label: string }> = [
  { id: 'TUITION', label: 'Tuition Fee' },
  { id: 'LAB', label: 'Science & Tech Lab' },
  { id: 'LIBRARY', label: 'Library & Resources' },
  { id: 'TRANSPORT', label: 'Transport' },
  { id: 'EXAM', label: 'Examination & Assessment' },
  { id: 'OTHER', label: 'Other Campus Fee' },
];

const CURRENCIES = ['RWF', 'USD', 'EUR', 'GBP', 'KES'] as const;

const PAYMENT_CHANNELS: Array<{ id: PaymentGatewayProvider; label: string }> = [
  { id: 'MOBILE_MONEY', label: 'Mobile Money (MTN MoMo / Airtel Money)' },
  { id: 'CASH_RECEIPT', label: 'Cash (Official Receipt Required)' },
  { id: 'BANK_TRANSFER', label: 'Bank Transfer / Deposit Slip' },
  { id: 'SANDBOX', label: 'Signed Checkout (Sandbox Verification)' },
  { id: 'FLUTTERWAVE', label: 'Flutterwave (Cards & Mobile Money)' },
  { id: 'STRIPE', label: 'Stripe Card Checkout' },
];

export const TuitionAndFeesView: React.FC<
  ModuleContextProps & {
    invoices: FeeInvoice[];
    schools: School[];
    allUsers?: UserProfile[];
    linkedChildren?: ParentLinkedStudentSummary[];
    isOffline?: boolean;
    businessConfig?: BusinessSetupConfig | null;
    entitlements?: CampusEntitlements;
    onRequestUpgrade?: (requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL', featureName: string) => Promise<void> | void;
    onOpenSubscription?: () => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  invoices,
  schools,
  allUsers = [],
  linkedChildren = [],
  isOffline = false,
  businessConfig = null,
  entitlements,
  onRequestUpgrade,
  onOpenSubscription,
}) => {
  const isAdmin = user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
  const [statusFilter, setStatusFilter] = useState<'ALL' | FeeInvoiceStatus>('ALL');
  const [childFilter, setChildFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Admin Create Single Invoice state (Default RWF 50,000 + Written Terms / No Informal Credit)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [manualStudentName, setManualStudentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [termLabel, setTermLabel] = useState('Term 1 · 2026');
  const [title, setTitle] = useState('Semester Tuition Fee');
  const [category, setCategory] = useState<FeeInvoiceCategory>('TUITION');
  const [currency, setCurrency] = useState<string>(businessConfig?.defaultCurrency || 'RWF');
  const [amountDue, setAmountDue] = useState('50000');
  const [amountPaid, setAmountPaid] = useState('0');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 21);
    return d.toISOString().slice(0, 10);
  });
  const [writtenAgreementRef, setWrittenAgreementRef] = useState('AGR-2026-TERM1');
  const [namedSchoolContact, setNamedSchoolContact] = useState(user.displayName || 'School Bursar');
  const [paymentTermsConfirmed, setPaymentTermsConfirmed] = useState(true);
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);

  // Admin Record Payment modal/drawer state
  const [paymentTarget, setPaymentTarget] = useState<FeeInvoice | null>(null);
  const [paymentAmountInput, setPaymentAmountInput] = useState('');
  const [paymentRefInput, setPaymentRefInput] = useState('');
  const [paymentChannel, setPaymentChannel] = useState<PaymentGatewayProvider>(
    businessConfig?.paymentGatewayMode || 'MOBILE_MONEY'
  );
  const [paymentBusy, setPaymentBusy] = useState(false);

  // Parent submit payment reference state
  const [refDrafts, setRefDrafts] = useState<Record<string, string>>({});
  const [submittingRefId, setSubmittingRefId] = useState<string | null>(null);

  // Printable Receipt Modal state
  const [receiptInvoice, setReceiptInvoice] = useState<FeeInvoice | null>(null);

  // Payment Gateway Checkout Modal state
  const configuredGateway: PaymentGatewayProvider =
    businessConfig?.paymentGatewayMode && businessConfig.paymentGatewayMode !== 'MANUAL_BANK'
      ? businessConfig.paymentGatewayMode
      : 'MOBILE_MONEY';
  const [selectedGatewayProvider, setSelectedGatewayProvider] =
    useState<PaymentGatewayProvider>(configuredGateway);
  const [gatewayTarget, setGatewayTarget] = useState<FeeInvoice | null>(null);
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [gatewayVerifying, setGatewayVerifying] = useState(false);
  const [gatewaySession, setGatewaySession] = useState<{
    mode: 'LIVE_PROCESSOR' | 'SANDBOX_CHECKOUT';
    provider: PaymentGatewayProvider;
    sessionId: string;
    checkoutUrl?: string;
    verificationToken?: string;
    amount: number;
    currency: string;
    liveKeyMissing?: boolean;
    instructions?: string;
  } | null>(null);

  const studentRoster = useMemo(
    () =>
      allUsers.filter(
        (u) => u.role === 'STUDENT' && (!user.schoolId || !u.schoolId || u.schoolId === user.schoolId)
      ),
    [allUsers, user.schoolId]
  );

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === user.schoolId) || schools[0],
    [schools, user.schoolId]
  );

  const visibleInvoices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (!isAdmin && childFilter !== 'ALL' && inv.studentId !== childFilter) return false;
      if (
        q &&
        !inv.studentName.toLowerCase().includes(q) &&
        !inv.title.toLowerCase().includes(q) &&
        !inv.termLabel.toLowerCase().includes(q) &&
        !(inv.receiptNumber || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [invoices, statusFilter, isAdmin, childFilter, searchTerm]);

  const metrics = useMemo(() => {
    const totalBilled = visibleInvoices.reduce((acc, inv) => acc + (Number(inv.amountDue) || 0), 0);
    const totalCollected = visibleInvoices.reduce((acc, inv) => acc + (Number(inv.amountPaid) || 0), 0);
    const outstanding = Math.max(0, totalBilled - totalCollected);
    const overdueCount = visibleInvoices.filter((inv) => inv.status === 'OVERDUE').length;
    const primaryCurrency = visibleInvoices[0]?.currency || businessConfig?.defaultCurrency || 'RWF';
    return { totalBilled, totalCollected, outstanding, overdueCount, primaryCurrency };
  }, [visibleInvoices, businessConfig?.defaultCurrency]);

  const handleSelectStudent = (uid: string) => {
    setSelectedStudentId(uid);
    const stu = studentRoster.find((s) => s.uid === uid);
    if (stu) {
      setManualStudentName(stu.displayName || stu.email);
      if (!parentEmail && stu.guardianEmail) {
        setParentEmail(stu.guardianEmail);
      }
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (entitlements && !entitlements.tuitionMoMoBilling) {
      notify('Upgrade to Institutional Plan (RWF 50,000/mo) or 1-Month Free Pilot to issue live invoices.', 'info');
      return;
    }
    const stuName = manualStudentName.trim();
    const cleanParentEmail = parentEmail.trim().toLowerCase();
    if (!stuName || !cleanParentEmail || !title.trim()) {
      notify('Student name, parent email, and fee title are required.', 'error');
      return;
    }
    if (!paymentTermsConfirmed || !writtenAgreementRef.trim() || !namedSchoolContact.trim()) {
      notify('No informal credit: confirm written agreement ref, named school contact, and due date.', 'error');
      return;
    }
    const resolvedSchoolId = activeSchool?.id || user.schoolId || schools[0]?.id || '';
    if (!resolvedSchoolId) {
      notify('Register or select a Partner School before issuing fee invoices.', 'error');
      return;
    }
    setCreating(true);
    try {
      await createFeeInvoice(user, {
        schoolId: resolvedSchoolId,
        schoolName: activeSchool?.name || user.schoolName || 'EduPulse Partner School',
        studentId: selectedStudentId || `manual_${stuName.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        studentName: stuName,
        parentEmail: cleanParentEmail,
        termLabel: termLabel.trim() || 'Term 1 · 2026',
        title: title.trim(),
        category,
        currency,
        amountDue: Number(amountDue) || 0,
        amountPaid: Number(amountPaid) || 0,
        dueDate,
        paymentTermsConfirmed,
        writtenAgreementRef: writtenAgreementRef.trim(),
        namedSchoolContact: namedSchoolContact.trim(),
        notes,
      });
      setShowCreateForm(false);
      setNotes('');
      notify(`Fee invoice created for ${stuName}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create invoice.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleBatchGenerateForStudents = async () => {
    if (!isAdmin || studentRoster.length === 0) {
      notify('No student accounts found in this school roster yet.', 'info');
      return;
    }
    if (entitlements && !entitlements.tuitionMoMoBilling) {
      notify('Upgrade to Institutional Plan (RWF 50,000/mo) or Free Pilot to run batch billing.', 'info');
      return;
    }
    if (!paymentTermsConfirmed || !writtenAgreementRef.trim() || !namedSchoolContact.trim()) {
      notify('Confirm written agreement ref and named school contact before batch billing.', 'error');
      return;
    }
    const resolvedSchoolId = activeSchool?.id || user.schoolId || schools[0]?.id || '';
    if (!resolvedSchoolId) {
      notify('Register or select a Partner School before batch-generating fee invoices.', 'error');
      return;
    }
    setBatchBusy(true);
    let created = 0;
    try {
      for (const stu of studentRoster.slice(0, 25)) {
        const stuEmail = (stu.guardianEmail || stu.linkedSchoolEmail || stu.email).toLowerCase();
        await createFeeInvoice(user, {
          schoolId: resolvedSchoolId,
          schoolName: activeSchool?.name || user.schoolName || 'EduPulse Partner School',
          studentId: stu.uid,
          studentName: stu.displayName || stu.email,
          parentEmail: stuEmail,
          termLabel: termLabel.trim() || 'Term 1 · 2026',
          title: title.trim() || 'Term Tuition Fee',
          category,
          currency,
          amountDue: Number(amountDue) || 50000,
          amountPaid: 0,
          dueDate,
          paymentTermsConfirmed,
          writtenAgreementRef: writtenAgreementRef.trim(),
          namedSchoolContact: namedSchoolContact.trim(),
          notes: 'Issued via Campus Batch Fee Generator',
        });
        created += 1;
      }
      notify(`Generated ${created} term fee invoice(s) for campus students.`, 'success');
    } catch (err: unknown) {
      notify(
        err instanceof Error
          ? err.message
          : `Created ${created} invoices before encountering an error.`,
        'error'
      );
    } finally {
      setBatchBusy(false);
    }
  };

  const handleAdminRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !paymentTarget) return;
    setPaymentBusy(true);
    try {
      await recordFeePayment(user, paymentTarget, {
        paymentAmount: Number(paymentAmountInput) || 0,
        paymentReference: paymentRefInput
          ? `${paymentChannel}: ${paymentRefInput}`
          : `${paymentChannel} Official Receipt`,
      });
      setPaymentTarget(null);
      setPaymentAmountInput('');
      setPaymentRefInput('');
      notify('Fee payment recorded & official receipt updated.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not record payment.', 'error');
    } finally {
      setPaymentBusy(false);
    }
  };

  const handleOpenGatewayCheckout = async (inv: FeeInvoice, overrideProvider?: PaymentGatewayProvider) => {
    const balance = Math.max(0, Math.round(((inv.amountDue || 0) - (inv.amountPaid || 0)) * 100) / 100);
    if (balance <= 0) {
      notify('This invoice is already paid in full.', 'info');
      return;
    }
    if (isOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      notify('Online Payment Gateway requires an active internet connection.', 'info');
      return;
    }
    const chosenProvider = overrideProvider || selectedGatewayProvider || configuredGateway;
    setSelectedGatewayProvider(chosenProvider);
    setGatewayTarget(inv);
    setGatewaySession(null);
    setGatewayBusy(true);
    try {
      const res = await authenticatedApiFetch('/api/payments/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: inv.id,
          title: inv.title,
          studentName: inv.studentName,
          schoolName: inv.schoolName,
          currency: inv.currency,
          amount: balance,
          provider: chosenProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not initialize payment gateway session.');
      }
      setGatewaySession(data);
      if (isAdmin && data?.sessionId) {
        await markInvoiceGatewayCheckout(user, inv.id, {
          provider: data.provider || chosenProvider,
          sessionId: data.sessionId,
          checkoutUrl: data.checkoutUrl,
        }).catch(() => {});
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to start payment gateway checkout.', 'error');
      setGatewayTarget(null);
    } finally {
      setGatewayBusy(false);
    }
  };

  const handleVerifyGatewayCheckout = async () => {
    if (!gatewayTarget || !gatewaySession?.verificationToken) {
      notify('Verification token is required to confirm payment.', 'info');
      return;
    }
    setGatewayVerifying(true);
    try {
      const res = await authenticatedApiFetch('/api/payments/verify-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: gatewayTarget.id,
          provider: gatewaySession.provider,
          sessionId: gatewaySession.sessionId,
          verificationToken: gatewaySession.verificationToken,
          expectedAmount: gatewaySession.amount,
          expectedCurrency: gatewaySession.currency,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.verified) {
        throw new Error(data?.error || 'Payment verification failed.');
      }
      if (isAdmin) {
        await settleFeeInvoiceWithGateway(user, gatewayTarget, {
          provider: (data.provider || gatewaySession.provider) as PaymentGatewayProvider,
          sessionId: String(data.sessionId || gatewaySession.sessionId),
          paymentAmount: Number(data.amountPaid) || gatewaySession.amount,
          paymentReference: String(data.paymentReference || `GW-${gatewaySession.sessionId.slice(-8)}`),
        });
        notify('Gateway payment verified, invoice settled, and receipt issued.', 'success');
      } else {
        await submitFeePaymentReference(
          user,
          gatewayTarget.id,
          `GW:${String(data.paymentReference || gatewaySession.sessionId)} (${gatewaySession.provider})`
        );
        notify('Verified gateway payment reference sent to School Bursar for final receipting.', 'success');
      }
      setGatewayTarget(null);
      setGatewaySession(null);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Payment verification could not be completed.', 'error');
    } finally {
      setGatewayVerifying(false);
    }
  };

  const handleParentSubmitReference = async (inv: FeeInvoice) => {
    const refText = (refDrafts[inv.id] || '').trim();
    if (!refText) {
      notify('Enter a transaction slip or bank reference number first.', 'info');
      return;
    }
    setSubmittingRefId(inv.id);
    try {
      if (isOffline || !navigator.onLine) {
        await enqueueOfflineMutation('FEE_PAYMENT_REF', `Fee ref: ${inv.title}`, {
          invoiceId: inv.id,
          paymentReference: refText,
        });
        notify('Offline: payment reference queued in Sync Outbox.', 'info');
      } else {
        await submitFeePaymentReference(user, inv.id, refText);
        notify('Payment reference submitted to School Bursar.', 'success');
      }
      setRefDrafts((prev) => ({ ...prev, [inv.id]: '' }));
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to submit payment reference.', 'error');
    } finally {
      setSubmittingRefId(null);
    }
  };

  const handleSendDueReminder = async (inv: FeeInvoice) => {
    if (!isAdmin) return;
    const recipient = allUsers.find(
      (u) => u.email.toLowerCase() === inv.parentEmail.toLowerCase()
    );
    if (!recipient) {
      notify(`Parent portal account for ${inv.parentEmail} has not signed in yet.`, 'info');
      return;
    }
    try {
      await createRecord('notifications', {
        recipientId: recipient.uid,
        type: 'FEE_REMINDER',
        title: `Tuition & Fee Reminder: ${inv.title}`,
        body: `Balance of ${(inv.amountDue - inv.amountPaid).toFixed(2)} ${inv.currency} for ${inv.studentName} is due ${inv.dueDate}.`,
        read: false,
        linkTab: 'fees',
      });
      notify(`Fee reminder notification sent to ${inv.parentEmail}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed sending reminder.', 'error');
    }
  };

  const exportCsv = () => {
    const header = [
      'Student',
      'Parent Email',
      'Term',
      'Title',
      'Category',
      'Currency',
      'Amount Due',
      'Amount Paid',
      'Balance',
      'Due Date',
      'Status',
      'Receipt',
      'Reference',
    ];
    const rows = visibleInvoices.map((i) => [
      `"${i.studentName.replace(/"/g, '""')}"`,
      i.parentEmail,
      `"${i.termLabel.replace(/"/g, '""')}"`,
      `"${i.title.replace(/"/g, '""')}"`,
      i.category,
      i.currency,
      i.amountDue.toFixed(2),
      i.amountPaid.toFixed(2),
      Math.max(0, i.amountDue - i.amountPaid).toFixed(2),
      i.dueDate,
      i.status,
      i.receiptNumber || '',
      `"${(i.paymentReference || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edupulse-tuition-fees-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="tuition"
        eyebrow={isAdmin ? 'School Bursar & Tuition Billing' : 'Family Tuition Ledger & Receipts'}
        title="Tuition & Fee Tracking"
        subtitle={
          isAdmin
            ? 'Issue single or batch term invoices, record incoming family payments, send due reminders, and export reconciliation statements.'
            : 'View real-time school tuition balances, submit bank or mobile money payment references, and print official fee receipts.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showCreateForm ? 'Close Invoice Form' : 'New Fee Invoice'}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Financial KPI Summary Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Billed
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {metrics.primaryCurrency} {metrics.totalBilled.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {visibleInvoices.length} invoice(s) shown
          </div>
        </div>
        <div className="glass-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Total Paid
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {metrics.primaryCurrency} {metrics.totalCollected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Confirmed school receipts</div>
        </div>
        <div className="glass-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Balance Outstanding
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {metrics.primaryCurrency} {metrics.outstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Remaining payable</div>
        </div>
        <div className="glass-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
            Overdue Invoices
          </div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
            {metrics.overdueCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Require immediate follow-up</div>
        </div>
      </div>

      {/* Institutional Tuition Billing Soft Gate Preview for Unsubscribed Admins */}
      {isAdmin && entitlements && !entitlements.tuitionMoMoBilling && (
        <PaidFeaturePreviewGate
          unlocked={false}
          entitlements={entitlements}
          featureTitle="Tuition Billing with Mobile Money, Bank Transfer & Official Cash Receipts"
          featureDescription="Issue term fee invoices in RWF or USD, track written agreement references (no informal credit), batch-bill classes, and generate numbered official RCP receipts across MTN/Airtel MoMo, Bank Transfer, and Cash."
          bullets={[
            'MTN MoMo / Airtel Money, Bank Slip & Cash-with-Receipt settlement channels',
            'Mandatory written agreement ref, due date, and named school contact (no informal credit)',
            'Batch term invoice generator & instant printable family receipts',
          ]}
          onRequestUpgrade={onRequestUpgrade}
          onOpenSubscription={onOpenSubscription}
        >
          <div className="glass-card p-4 text-xs">
            <div className="font-semibold text-slate-900 dark:text-white">
              Preview: Tuition &amp; Fee Bursar Billing Suite (RWF 50,000/school/month or 1-Month Free Pilot)
            </div>
            <p className="mt-1 text-slate-500 dark:text-slate-400">
              Families retain read-only fee transparency at RWF 0 forever; campus billing automation unlocks when subscribed.
            </p>
          </div>
        </PaidFeaturePreviewGate>
      )}

      {/* Admin Create Single / Batch Invoice Form */}
      {isAdmin && showCreateForm && (!entitlements || entitlements.tuitionMoMoBilling) && (
        <form
          onSubmit={handleCreateInvoice}
          className="glass-card space-y-4 p-5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Issue Tuition or Campus Fee Invoice
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Assign to an individual student &amp; parent email, or batch-bill active students in {activeSchool?.name || 'your campus'}.
              </p>
            </div>
            <button
              type="button"
              disabled={batchBusy || studentRoster.length === 0}
              onClick={() => void handleBatchGenerateForStudents()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Users className="h-3.5 w-3.5" />
              <span>
                {batchBusy
                  ? 'Billing Campus...'
                  : `Batch Generate for ${studentRoster.length} Student(s)`}
              </span>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Select Enrolled Student (Optional)
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => handleSelectStudent(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Manual Student Entry...</option>
                {studentRoster.map((stu) => (
                  <option key={stu.uid} value={stu.uid}>
                    {stu.displayName} ({stu.className || stu.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Student Full Name *
              </label>
              <input
                required
                value={manualStudentName}
                onChange={(e) => setManualStudentName(e.target.value)}
                placeholder="e.g. Aline Mukamana"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Parent / Guardian Email *
              </label>
              <input
                required
                type="email"
                value={parentEmail}
                onChange={(e) => setParentEmail(e.target.value)}
                placeholder="parent@familydomain.com"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Fee Title *
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Academic Term
              </label>
              <input
                value={termLabel}
                onChange={(e) => setTermLabel(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FeeInvoiceCategory)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {FEE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Amount Due *
              </label>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={amountDue}
                onChange={(e) => setAmountDue(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Initial Paid
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Due Date *
              </label>
              <input
                required
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Written Agreement Reference *
              </label>
              <input
                required
                value={writtenAgreementRef}
                onChange={(e) => setWrittenAgreementRef(e.target.value)}
                placeholder="AGR-2026-TERM1"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Named School Contact *
              </label>
              <input
                required
                value={namedSchoolContact}
                onChange={(e) => setNamedSchoolContact(e.target.value)}
                placeholder="Bursar / Administrator full name"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            <input
              type="checkbox"
              checked={paymentTermsConfirmed}
              onChange={(e) => setPaymentTermsConfirmed(e.target.checked)}
            />
            <span>
              No informal credit policy confirmed: invoice includes written agreement reference, payment due date, and named school contact.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional payment instructions (e.g. MTN MoMo code / Bank account / Cash receipt desk)"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={creating}
              className={`rounded-xl px-5 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              {creating ? 'Issuing Invoice...' : 'Create Fee Invoice'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'PENDING', 'PARTIAL', 'PAID', 'OVERDUE'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl px-3 py-1.5 font-semibold transition ${
                statusFilter === st
                  ? `${palette.primaryBg} text-white`
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isAdmin && linkedChildren.length > 1 && (
            <select
              value={childFilter}
              onChange={(e) => setChildFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="ALL">All Linked Children</option>
              {linkedChildren.map((ch) => (
                <option key={ch.studentId} value={ch.studentId}>
                  {ch.studentName}
                </option>
              ))}
            </select>
          )}
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by student, term, or receipt..."
            className="w-56 rounded-xl border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
      </div>

      {/* Invoices Table / Ledger */}
      {visibleInvoices.length === 0 ? (
        <IllustratedEmptyState
          scene="tuition"
          title="No tuition or fee invoices match the current filter."
          description={
            isAdmin
              ? 'Register a Partner School and click “New Fee Invoice” above to issue a fee bill or batch-generate term invoices.'
              : 'No fee invoices are currently assigned to your family account.'
          }
        />
      ) : (
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Student &amp; Term</th>
                  <th className="px-4 py-3">Fee Item</th>
                  <th className="px-4 py-3 text-right">Due</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Due Date &amp; Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleInvoices.map((inv) => {
                  const balance = Math.max(0, (inv.amountDue || 0) - (inv.amountPaid || 0));
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {inv.studentName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {inv.termLabel} · {inv.parentEmail}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {inv.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {inv.category}
                          {inv.gatewayProvider ? ` · ${inv.gatewayProvider}` : ''}
                          {inv.paymentReference ? ` · Ref: ${inv.paymentReference}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {inv.currency} {inv.amountDue.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {inv.currency} {inv.amountPaid.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {inv.currency} {balance.toFixed(2)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {inv.dueDate}
                        </div>
                        <span
                          className={`mt-1 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                            inv.status === 'PAID'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : inv.status === 'OVERDUE'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                              : inv.status === 'PARTIAL'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {inv.status === 'PAID' && <CheckCircle2 className="h-3 w-3" />}
                          {inv.status === 'OVERDUE' && <AlertTriangle className="h-3 w-3" />}
                          <span>{inv.status}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {isAdmin ? (
                            <>
                              {balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenGatewayCheckout(inv)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>Gateway</span>
                                </button>
                              )}
                              {balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPaymentTarget(inv);
                                    setPaymentAmountInput(balance.toFixed(2));
                                    setPaymentRefInput(inv.paymentReference || '');
                                  }}
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white ${palette.primaryBg}`}
                                >
                                  <CreditCard className="h-3 w-3" />
                                  <span>Record Payment</span>
                                </button>
                              )}
                              {balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void handleSendDueReminder(inv)}
                                  title="Send Due Reminder"
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                                >
                                  <Bell className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setReceiptInvoice(inv)}
                                title="Printable Statement / Receipt"
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  askConfirm({
                                    title: 'Delete Fee Invoice',
                                    description: `Delete invoice "${inv.title}" for ${inv.studentName}?`,
                                    confirmLabel: 'Delete Invoice',
                                    variant: 'danger',
                                    onConfirm: async () => {
                                      await deleteFeeInvoice(inv.id);
                                      notify('Fee invoice deleted.', 'info');
                                    },
                                  })
                                }
                                title="Delete Invoice"
                                className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenGatewayCheckout(inv)}
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white ${palette.primaryBg}`}
                                >
                                  <CreditCard className="h-3 w-3" />
                                  <span>Pay Online</span>
                                </button>
                              )}
                              {balance > 0 && (
                                <div className="flex items-center gap-1">
                                  <input
                                    value={refDrafts[inv.id] || ''}
                                    onChange={(e) =>
                                      setRefDrafts((prev) => ({ ...prev, [inv.id]: e.target.value }))
                                    }
                                    placeholder="Slip / Txn Ref"
                                    className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                                  />
                                  <button
                                    type="button"
                                    disabled={submittingRefId === inv.id}
                                    onClick={() => void handleParentSubmitReference(inv)}
                                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                  >
                                    {submittingRefId === inv.id ? 'Sending...' : 'Submit Ref'}
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => setReceiptInvoice(inv)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                              >
                                <Printer className="h-3 w-3" />
                                <span>Receipt</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admin Record Payment Modal */}
      {isAdmin && paymentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAdminRecordPayment}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Record Payment — {paymentTarget.studentName}
              </h3>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <div className="font-semibold text-slate-900 dark:text-white">
                {paymentTarget.title}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Remaining Balance:{' '}
                <span className="font-mono font-bold tabular-nums">
                  {paymentTarget.currency}{' '}
                  {Math.max(0, paymentTarget.amountDue - paymentTarget.amountPaid).toFixed(2)}
                </span>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold">
                Settlement Channel *
              </label>
              <select
                value={paymentChannel}
                onChange={(e) => setPaymentChannel(e.target.value as PaymentGatewayProvider)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {PAYMENT_CHANNELS.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">
                Payment Amount ({paymentTarget.currency}) *
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={paymentAmountInput}
                onChange={(e) => setPaymentAmountInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">
                MoMo Transaction / Bank Slip / Cash Receipt Reference
              </label>
              <input
                value={paymentRefInput}
                onChange={(e) => setPaymentRefInput(e.target.value)}
                placeholder="e.g. MOMO-992817 / BK-SLIP-04 / CASH-DESK-01"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={paymentBusy}
                className={`rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {paymentBusy ? 'Saving...' : 'Confirm Payment & Issue Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Official Fee Receipt Modal */}
      {receiptInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Official School Fee Receipt &amp; Statement
                </div>
                <h3 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
                  {receiptInvoice.schoolName}
                </h3>
                <div className="text-[11px] text-slate-500">
                  Receipt #{receiptInvoice.receiptNumber || receiptInvoice.id.slice(0, 10).toUpperCase()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptInvoice(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-950">
              <div>
                <div className="text-[10px] text-slate-500">Student</div>
                <div className="font-bold text-slate-900 dark:text-white">
                  {receiptInvoice.studentName}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Guardian Email</div>
                <div className="font-medium text-slate-900 dark:text-white">
                  {receiptInvoice.parentEmail}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Term &amp; Item</div>
                <div className="font-medium text-slate-900 dark:text-white">
                  {receiptInvoice.termLabel} — {receiptInvoice.title}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Status &amp; Due Date</div>
                <div className="font-bold text-slate-900 dark:text-white">
                  {receiptInvoice.status} (Due {receiptInvoice.dueDate})
                </div>
              </div>
            </div>

            <div className="space-y-2 border-y border-slate-200 py-3 dark:border-slate-800">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Total Billed</span>
                <span className="font-mono font-semibold tabular-nums">
                  {receiptInvoice.currency} {receiptInvoice.amountDue.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Total Paid</span>
                <span className="font-mono font-bold tabular-nums">
                  {receiptInvoice.currency} {receiptInvoice.amountPaid.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-white">
                <span>Remaining Balance</span>
                <span className="font-mono tabular-nums">
                  {receiptInvoice.currency}{' '}
                  {Math.max(0, receiptInvoice.amountDue - receiptInvoice.amountPaid).toFixed(2)}
                </span>
              </div>
              {receiptInvoice.paymentReference && (
                <div className="text-[11px] text-slate-500">
                  Payment Reference: {receiptInvoice.paymentReference}
                  {receiptInvoice.gatewayProvider ? ` · Gateway: ${receiptInvoice.gatewayProvider}` : ''}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setReceiptInvoice(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold dark:border-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Receipt</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Gateway Checkout Modal */}
      {gatewayTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {businessConfig?.merchantDisplayName || gatewayTarget.schoolName}
                </div>
                <h3 className="mt-0.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                  Online Payment Gateway Checkout
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGatewayTarget(null);
                  setGatewaySession(null);
                }}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="font-semibold text-slate-900 dark:text-white">
                {gatewayTarget.title}
              </div>
              <div className="text-[11px] text-slate-500">
                Student: {gatewayTarget.studentName} · Term: {gatewayTarget.termLabel}
              </div>
              <div className="mt-2 flex items-baseline justify-between border-t border-slate-200 pt-2 dark:border-slate-800">
                <span className="text-[11px] font-medium text-slate-500">Amount Payable</span>
                <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                  {gatewayTarget.currency}{' '}
                  {Math.max(0, gatewayTarget.amountDue - gatewayTarget.amountPaid).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Payment Channel
              </label>
              <select
                value={selectedGatewayProvider}
                onChange={(e) => {
                  const next = e.target.value as PaymentGatewayProvider;
                  setSelectedGatewayProvider(next);
                  if (gatewayTarget) void handleOpenGatewayCheckout(gatewayTarget, next);
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {PAYMENT_CHANNELS.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label}
                  </option>
                ))}
              </select>
            </div>

            {gatewayBusy ? (
              <div className="rounded-xl border border-slate-200 p-4 text-center text-slate-600 dark:border-slate-800 dark:text-slate-300">
                Initializing signed checkout session with {selectedGatewayProvider}...
              </div>
            ) : gatewaySession ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Gateway Provider
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {gatewaySession.provider}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Checkout Session</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {gatewaySession.sessionId.slice(0, 22)}
                    </span>
                  </div>
                  {gatewaySession.instructions && (
                    <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {gatewaySession.instructions}
                    </p>
                  )}
                  {gatewaySession.liveKeyMissing && (
                    <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">
                      Live processor secret is not configured in server environment; running signed Sandbox Verification Checkout.
                    </p>
                  )}
                </div>

                {gatewaySession.mode === 'LIVE_PROCESSOR' && toSafeExternalUrl(gatewaySession.checkoutUrl) ? (
                  <a
                    href={toSafeExternalUrl(gatewaySession.checkoutUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Continue to {gatewaySession.provider} Hosted Checkout</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={gatewayVerifying}
                    onClick={() => void handleVerifyGatewayCheckout()}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>
                      {gatewayVerifying
                        ? 'Verifying Payment Signature...'
                        : isAdmin
                        ? 'Complete Verification & Settle Receipt'
                        : 'Verify & Submit Payment Confirmation'}
                    </span>
                  </button>
                )}
              </div>
            ) : null}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setGatewayTarget(null);
                  setGatewaySession(null);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold dark:border-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
