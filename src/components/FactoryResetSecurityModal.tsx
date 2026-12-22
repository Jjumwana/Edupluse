import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  factoryResetAllAppData,
  finalizeFactoryResetReload,
  generateSixDigitVerificationCode,
  hasGovernanceResetPassword,
  retryFailedFactoryResetCollections,
  saveGovernanceResetPassword,
  verifyGovernanceResetPassword,
} from '../lib/firestoreService';
import { sendGmailMessage } from '../lib/workspace';
import { UserProfile } from '../types/academic';

export type ResetSecurityModalMode = 'reset_flow' | 'manage_password';

interface FactoryResetSecurityModalProps {
  open: boolean;
  mode: ResetSecurityModalMode;
  user: UserProfile;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onPasswordStatusChanged: (configured: boolean) => void;
  onResetSummaryChange: (summary: { deletedDocs: number; failedCollections: string[] } | null) => void;
  onClose: () => void;
}

const STEP_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'Reset Password',
  2: 'Confirm Impact',
  3: 'Verification Code',
  4: 'Final Confirmation',
};

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function formatRemainingTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FactoryResetSecurityModal: React.FC<FactoryResetSecurityModalProps> = ({
  open,
  mode,
  user,
  notify,
  onPasswordStatusChanged,
  onResetSummaryChange,
  onClose,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [passwordConfigured, setPasswordConfigured] = useState<boolean | null>(null);
  const [passwordFormMode, setPasswordFormMode] = useState<'verify' | 'create' | 'change'>('verify');

  // Step 1 password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [step1Busy, setStep1Busy] = useState(false);
  const [step1Error, setStep1Error] = useState('');

  // Step 2 explicit "Are you sure?" acknowledgement
  const [understoodImpact, setUnderstoodImpact] = useState(false);

  // Step 3 one-time verification code
  const [otpCode, setOtpCode] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState(0);
  const [otpRemainingMs, setOtpRemainingMs] = useState(0);
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [otpGmailStatus, setOtpGmailStatus] = useState<'idle' | 'sending' | 'sent' | 'fallback'>('idle');
  const [otpGmailDetail, setOtpGmailDetail] = useState('');
  const [otpShowBackup, setOtpShowBackup] = useState(false);
  const [otpCopied, setOtpCopied] = useState(false);
  const [otpError, setOtpError] = useState('');

  // Step 4 final confirmation & execution
  const [finalPhrase, setFinalPhrase] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetProgress, setResetProgress] = useState('');
  const [step4Summary, setStep4Summary] = useState<{
    deletedDocs: number;
    failedCollections: string[];
  } | null>(null);

  const onPasswordStatusChangedRef = useRef(onPasswordStatusChanged);
  useEffect(() => {
    onPasswordStatusChangedRef.current = onPasswordStatusChanged;
  }, [onPasswordStatusChanged]);

  // Initialize / reset modal state whenever opened
  useEffect(() => {
    if (!open) return;

    let active = true;
    setStep(1);
    setPasswordConfigured(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setStep1Busy(false);
    setStep1Error('');
    setUnderstoodImpact(false);
    setOtpCode('');
    setOtpInput('');
    setOtpExpiresAt(0);
    setOtpRemainingMs(0);
    setOtpAttempts(0);
    setOtpGmailStatus('idle');
    setOtpGmailDetail('');
    setOtpShowBackup(false);
    setOtpCopied(false);
    setOtpError('');
    setFinalPhrase('');
    setResetBusy(false);
    setResetProgress('');
    setStep4Summary(null);

    hasGovernanceResetPassword(user.uid)
      .then((configured) => {
        if (!active) return;
        setPasswordConfigured(configured);
        onPasswordStatusChangedRef.current(configured);
        if (!configured) {
          setPasswordFormMode('create');
        } else if (mode === 'manage_password') {
          setPasswordFormMode('change');
        } else {
          setPasswordFormMode('verify');
        }
      })
      .catch(() => {
        if (!active) return;
        setPasswordConfigured(false);
        setPasswordFormMode('create');
      });

    return () => {
      active = false;
    };
  }, [open, mode, user.uid]);

  // Escape key closes modal unless destructive wipe is running
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !resetBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, resetBusy, onClose]);

  // Live countdown timer for Step 3 OTP
  useEffect(() => {
    if (!open || step !== 3 || !otpExpiresAt) return;
    const tick = () => {
      setOtpRemainingMs(Math.max(0, otpExpiresAt - Date.now()));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [open, step, otpExpiresAt]);

  if (!open) return null;

  const issueVerificationCode = async () => {
    const freshCode = generateSixDigitVerificationCode();
    const expiresAt = Date.now() + OTP_TTL_MS;
    setOtpCode(freshCode);
    setOtpInput('');
    setOtpExpiresAt(expiresAt);
    setOtpRemainingMs(OTP_TTL_MS);
    setOtpAttempts(0);
    setOtpError('');
    setOtpCopied(false);
    setOtpShowBackup(false);
    setOtpGmailStatus('sending');
    setOtpGmailDetail(`Sending 6-digit verification code to ${user.email}...`);

    try {
      await sendGmailMessage({
        to: user.email,
        subject: 'EduPulse Governance Factory Reset Verification Code',
        body: [
          'EduPulse Governance Security Check',
          '',
          `Your one-time Factory Reset verification code is: ${freshCode}`,
          '',
          'This code expires in 10 minutes and allows up to 5 verification attempts.',
          `Requested by Administrator: ${user.email}`,
          '',
          'If you did not initiate a Governance Factory Reset, close the security modal and update your Governance Reset Password immediately.',
        ].join('\n'),
      });
      setOtpGmailStatus('sent');
      setOtpGmailDetail(`Verification code sent to ${user.email} via Gmail.`);
    } catch {
      setOtpGmailStatus('fallback');
      setOtpGmailDetail(
        `Gmail delivery is unavailable in this browser session. Use the backup verification code below.`
      );
      setOtpShowBackup(true);
    }
  };

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStep1Error('');

    if (passwordFormMode === 'verify') {
      if (!currentPassword) {
        setStep1Error('Enter your Governance Reset Password to continue.');
        return;
      }
      setStep1Busy(true);
      try {
        const ok = await verifyGovernanceResetPassword(user.uid, currentPassword);
        if (!ok) {
          setStep1Error('Incorrect Governance Reset Password. Please check and try again.');
          return;
        }
        setCurrentPassword('');
        setStep(2);
      } catch (err: unknown) {
        setStep1Error(err instanceof Error ? err.message : 'Unable to verify Governance Reset Password.');
      } finally {
        setStep1Busy(false);
      }
      return;
    }

    if (passwordFormMode === 'change') {
      if (!currentPassword) {
        setStep1Error('Enter your current Governance Reset Password before setting a new one.');
        return;
      }
      if (newPassword.trim().length < 8) {
        setStep1Error('New Governance Reset Password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setStep1Error('New passwords do not match.');
        return;
      }
      setStep1Busy(true);
      try {
        const ok = await verifyGovernanceResetPassword(user.uid, currentPassword);
        if (!ok) {
          setStep1Error('Current Governance Reset Password is incorrect.');
          return;
        }
        await saveGovernanceResetPassword(user.uid, newPassword);
        setPasswordConfigured(true);
        onPasswordStatusChanged(true);
        notify('Governance Reset Password updated.', 'success');
        if (mode === 'manage_password') {
          onClose();
        } else {
          setCurrentPassword('');
          setNewPassword('');
          setConfirmPassword('');
          setStep(2);
        }
      } catch (err: unknown) {
        setStep1Error(err instanceof Error ? err.message : 'Unable to update Governance Reset Password.');
      } finally {
        setStep1Busy(false);
      }
      return;
    }

    // Create mode (first-time setup or after prior reset cleared security doc)
    if (newPassword.trim().length < 8) {
      setStep1Error('Governance Reset Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setStep1Error('Passwords do not match.');
      return;
    }

    setStep1Busy(true);
    try {
      await saveGovernanceResetPassword(user.uid, newPassword);
      setPasswordConfigured(true);
      onPasswordStatusChanged(true);
      notify('Governance Reset Password saved.', 'success');
      if (mode === 'manage_password') {
        onClose();
      } else {
        setNewPassword('');
        setConfirmPassword('');
        setStep(2);
      }
    } catch (err: unknown) {
      setStep1Error(err instanceof Error ? err.message : 'Unable to save Governance Reset Password.');
    } finally {
      setStep1Busy(false);
    }
  };

  const handleAdvanceFromStep2 = () => {
    if (!understoodImpact) return;
    setStep(3);
    void issueVerificationCode();
  };

  const handleStep3Submit = (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError('');

    if (!otpCode || otpRemainingMs <= 0 || Date.now() > otpExpiresAt) {
      setOtpError('This verification code has expired. Click Resend Code to issue a fresh 6-digit code.');
      return;
    }
    if (otpAttempts >= MAX_OTP_ATTEMPTS) {
      setOtpError('Maximum verification attempts reached. Click Resend Code to issue a fresh 6-digit code.');
      return;
    }

    const cleaned = otpInput.replace(/\D/g, '').trim();
    if (cleaned.length !== 6) {
      setOtpError('Enter the 6-digit verification code.');
      return;
    }

    if (cleaned !== otpCode) {
      const nextAttempts = otpAttempts + 1;
      setOtpAttempts(nextAttempts);
      const left = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
      setOtpError(
        left > 0
          ? `Incorrect verification code. ${left} attempt${left === 1 ? '' : 's'} remaining.`
          : 'Too many failed attempts. Click Resend Code to generate a new verification code.'
      );
      return;
    }

    setFinalPhrase('');
    setStep(4);
  };

  const handleExecuteFactoryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (finalPhrase.trim() !== 'DELETE ALL DATA' || resetBusy) return;

    setResetBusy(true);
    setResetProgress('Starting authorized Factory Reset & full cache wipe...');
    setStep4Summary(null);
    onResetSummaryChange(null);

    try {
      const result = await factoryResetAllAppData(user, (msg) => setResetProgress(msg));
      const summary = {
        deletedDocs: result.deletedDocuments,
        failedCollections: result.failedCollections,
      };
      setStep4Summary(summary);
      onResetSummaryChange(summary);

      if (result.failedCollections.length > 0) {
        notify(
          `Wiped ${result.deletedDocuments} record(s), but ${result.failedCollections.length} collection(s) need retry.`,
          'info'
        );
      } else {
        setResetProgress('Finalizing cache purge & loading clean workspace...');
        notify(
          `Factory Reset complete: wiped ${result.deletedDocuments} record(s) and all caches. Open sign-in stays enabled.`,
          'success'
        );
        await new Promise((r) => setTimeout(r, 450));
        await finalizeFactoryResetReload(result.deletedDocuments);
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Factory Reset encountered an error.', 'error');
    } finally {
      setResetBusy(false);
    }
  };

  const handleRetryFailedCollections = async () => {
    if (!step4Summary || step4Summary.failedCollections.length === 0 || resetBusy) return;
    setResetBusy(true);
    setResetProgress('Retrying remaining collections...');
    try {
      const retryRes = await retryFailedFactoryResetCollections(
        user,
        step4Summary.failedCollections,
        (msg) => setResetProgress(msg)
      );
      const updatedSummary = {
        deletedDocs: step4Summary.deletedDocs + retryRes.deletedDocuments,
        failedCollections: retryRes.failedCollections,
      };
      setStep4Summary(updatedSummary);
      onResetSummaryChange(updatedSummary);
      if (retryRes.failedCollections.length === 0) {
        setResetProgress('Finalizing cache purge & loading clean workspace...');
        notify(`Finished all remaining items (${retryRes.deletedDocuments} deleted).`, 'success');
        await new Promise((r) => setTimeout(r, 450));
        await finalizeFactoryResetReload(updatedSummary.deletedDocs);
      } else {
        notify(
          `${retryRes.failedCollections.length} collection(s) still blocked by network or rules.`,
          'info'
        );
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Retry failed.', 'error');
    } finally {
      setResetBusy(false);
    }
  };

  const isManageOnly = mode === 'manage_password';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isManageOnly ? 'Manage Governance Reset Password' : 'Factory Reset Security Verification'}
      onClick={() => {
        if (!resetBusy) onClose();
      }}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isManageOnly
                  ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
              }`}
            >
              {isManageOnly ? <KeyRound className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {isManageOnly
                  ? 'Governance Security · Reset Password'
                  : `Step ${step} of 4 · ${STEP_LABELS[step]}`}
              </p>
              <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-white">
                {isManageOnly
                  ? passwordConfigured
                    ? 'Update Governance Reset Password'
                    : 'Create Governance Reset Password'
                  : 'Factory Reset Security Check'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            disabled={resetBusy}
            onClick={onClose}
            aria-label="Close security modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4-Step Linear Progress Track */}
        {!isManageOnly && (
          <div className="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
            {([1, 2, 3, 4] as const).map((idx) => (
              <div
                key={idx}
                className={`h-1.5 rounded-full transition-colors ${
                  idx < step
                    ? 'bg-emerald-500'
                    : idx === step
                      ? 'bg-rose-600'
                      : 'bg-slate-200 dark:bg-slate-800'
                }`}
              />
            ))}
          </div>
        )}

        {/* Step 1: Governance Reset Password */}
        {step === 1 && (
          <form onSubmit={handleStep1Submit} className="mt-5 space-y-4">
            {passwordConfigured === null ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                Checking Governance Reset Password status...
              </div>
            ) : (
              <>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {passwordFormMode === 'create'
                    ? 'No Governance Reset Password is set yet for this Administrator account. Create an independent reset password (minimum 8 characters) to protect Factory Reset actions.'
                    : passwordFormMode === 'change'
                      ? 'Confirm your current Governance Reset Password before setting a new one.'
                      : 'Enter your Governance Reset Password to unlock the Factory Reset confirmation checks.'}
                </p>

                {(passwordFormMode === 'verify' || passwordFormMode === 'change') && (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {passwordFormMode === 'change' ? 'Current Reset Password' : 'Governance Reset Password'}
                    </label>
                    <div className="relative">
                      <input
                        type={showCurrentPassword ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(e) => {
                          setCurrentPassword(e.target.value);
                          setStep1Error('');
                        }}
                        autoFocus
                        autoComplete="current-password"
                        placeholder="Enter Governance Reset Password"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPassword((v) => !v)}
                        aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {(passwordFormMode === 'create' || passwordFormMode === 'change') && (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        New Governance Reset Password (min 8 characters)
                      </label>
                      <div className="relative">
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setStep1Error('');
                          }}
                          autoFocus={passwordFormMode === 'create'}
                          autoComplete="new-password"
                          placeholder="At least 8 characters"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Confirm Governance Reset Password
                      </label>
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setStep1Error('');
                        }}
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                  </>
                )}

                {step1Error && (
                  <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                    {step1Error}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {!isManageOnly && passwordConfigured ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStep1Error('');
                        setNewPassword('');
                        setConfirmPassword('');
                        setPasswordFormMode((m) => (m === 'verify' ? 'change' : 'verify'));
                      }}
                      className="text-xs font-semibold text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-white"
                    >
                      {passwordFormMode === 'verify' ? 'Change Reset Password' : 'Back to Password Check'}
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={step1Busy}
                      className="whitespace-nowrap shrink-0 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {step1Busy
                        ? 'Checking...'
                        : passwordFormMode === 'verify'
                          ? 'Verify Password'
                          : isManageOnly
                            ? 'Save Password'
                            : 'Save & Continue'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>
        )}

        {/* Step 2: Explicit "Are You Sure?" & Impact Review */}
        {step === 2 && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/25">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Are you sure you want to perform a complete Factory Reset?
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    This will permanently erase every campus, user profile, admin activity history, and EduPulse cache. This action cannot be undone.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
                <p className="font-semibold text-rose-700 dark:text-rose-300">Permanently Deleted</p>
                <ul className="mt-1.5 space-y-1 text-slate-600 dark:text-slate-300">
                  <li>· All users, admins, trusted IT &amp; roles</li>
                  <li>· All schools, subcollections &amp; logs</li>
                  <li>· Server caches, API registries &amp; queues</li>
                  <li>· IndexedDB vaults, SW &amp; local caches</li>
                </ul>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300">Preserved</p>
                <ul className="mt-1.5 space-y-1 text-slate-600 dark:text-slate-300">
                  <li>
                    · Bare-minimum Manager (<span className="font-mono break-all">{user.email}</span>)
                  </li>
                  <li>· Primary Manager portal role only</li>
                  <li>· Open verified sign-in for new users</li>
                </ul>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200">
              <input
                type="checkbox"
                checked={understoodImpact}
                onChange={(e) => setUnderstoodImpact(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <span>
                Yes, I am sure — permanently delete all EduPulse data, admin history, campus affiliation, and caches.
              </span>
            </label>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Back
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!understoodImpact}
                  onClick={handleAdvanceFromStep2}
                  className="whitespace-nowrap shrink-0 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-45"
                >
                  Continue to Verification Code
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: 6-Digit Verification Code (Gmail + Backup Display) */}
        {step === 3 && (
          <form onSubmit={handleStep3Submit} className="mt-5 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                  <Mail className="h-4 w-4 text-slate-500" />
                  <span>
                    {otpGmailStatus === 'sent'
                      ? 'Verification Code Emailed'
                      : otpGmailStatus === 'sending'
                        ? 'Dispatching Verification Code...'
                        : 'Backup Verification Code Active'}
                  </span>
                </div>
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    otpRemainingMs <= 60_000
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {formatRemainingTime(otpRemainingMs)}
                </span>
              </div>
              <p className="mt-1.5 text-slate-600 dark:text-slate-300">{otpGmailDetail}</p>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setOtpShowBackup((v) => !v)}
                  className="text-xs font-semibold text-slate-700 underline-offset-2 hover:underline dark:text-slate-200"
                >
                  {otpShowBackup ? 'Hide Backup Code' : 'Show Backup Code'}
                </button>
                <button
                  type="button"
                  disabled={otpGmailStatus === 'sending'}
                  onClick={() => void issueVerificationCode()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-45 dark:text-rose-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Resend Code</span>
                </button>
              </div>

              {otpShowBackup && otpCode && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <div>
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Backup One-Time Code
                    </span>
                    <span className="font-mono text-base font-bold tracking-[0.22em] text-slate-900 tabular-nums dark:text-white">
                      {otpCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(otpCode);
                        setOtpCopied(true);
                        window.setTimeout(() => setOtpCopied(false), 1800);
                      } catch {
                        // Clipboard unavailable
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {otpCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{otpCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Enter 6-Digit Verification Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpInput}
                onChange={(e) => {
                  setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setOtpError('');
                }}
                autoFocus
                placeholder="000000"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-center font-mono text-lg font-bold tracking-[0.35em] text-slate-900 tabular-nums focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {otpError && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                {otpError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Back
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={otpInput.length !== 6 || otpAttempts >= MAX_OTP_ATTEMPTS || otpRemainingMs <= 0}
                  className="whitespace-nowrap shrink-0 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-45"
                >
                  Verify Code
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Step 4: Final Typed Confirmation & Wipe Execution */}
        {step === 4 && (
          <form onSubmit={handleExecuteFactoryReset} className="mt-5 space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Password and verification code verified. Complete final confirmation to begin wipe.</span>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Type <span className="font-mono font-bold text-rose-600 dark:text-rose-400">DELETE ALL DATA</span> to authorize Factory Reset
              </label>
              <input
                type="text"
                disabled={resetBusy}
                value={finalPhrase}
                onChange={(e) => setFinalPhrase(e.target.value)}
                autoFocus
                placeholder="DELETE ALL DATA"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm font-semibold text-slate-900 focus:border-rose-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {(resetBusy || resetProgress) && (
              <div className="rounded-lg border border-rose-200/80 bg-rose-50/50 px-3 py-2 font-mono text-[11px] text-rose-800 dark:border-rose-900/50 dark:bg-slate-950/70 dark:text-rose-200">
                {resetProgress}
              </div>
            )}

            {step4Summary && !resetBusy && (
              <div
                className={`rounded-lg border px-3 py-2 font-mono text-[11px] ${
                  step4Summary.failedCollections.length > 0
                    ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                }`}
              >
                <div className="flex items-center gap-1.5 font-sans font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Deleted {step4Summary.deletedDocs} records while keeping bare-minimum Manager login &amp; open sign-in.</span>
                </div>
                {step4Summary.failedCollections.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Remaining collections ({step4Summary.failedCollections.length}):{' '}
                      {step4Summary.failedCollections.join(', ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRetryFailedCollections()}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-amber-600 px-2.5 py-1 font-sans text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      Retry Remaining Items
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setStep(3)}
                className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Back
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={onClose}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetBusy || finalPhrase.trim() !== 'DELETE ALL DATA'}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{resetBusy ? 'Wiping Database & Caches...' : 'Confirm & Wipe All App Data'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
