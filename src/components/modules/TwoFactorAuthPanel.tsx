import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getUserSecuritySettings, logAuditEvent, saveUserSecuritySettings } from '../../lib/firestoreService';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import { downloadPngDataUrl } from '../../lib/brandedQr';
import {
  buildOtpAuthUri,
  clearTwoFactorFailures,
  clearTwoFactorSession,
  generateBackupCodes,
  generateBase32Secret,
  generateQrDataUrl,
  getTwoFactorLockoutState,
  markTwoFactorSessionVerified,
  recordTwoFactorFailure,
  verifyAndConsumeBackupCode,
  verifyTotpCode,
} from '../../lib/totpAndSafety';
import {
  SystemGovernanceSettings,
  UserProfile,
  UserSecuritySettings,
} from '../../types/academic';
import { MemphisIllustration } from '../MemphisIllustration';

export const TwoFactorAuthPanel: React.FC<{
  user: UserProfile;
  palette: RolePalette;
  notify: (msg: string, kind?: ToastKind) => void;
  systemSettings?: SystemGovernanceSettings | null;
  onSecurityUpdated?: (settings: UserSecuritySettings | null) => void;
}> = ({ user, palette, notify, systemSettings, onSecurityUpdated }) => {
  const [loading, setLoading] = useState(true);
  const [sec, setSec] = useState<UserSecuritySettings | null>(null);
  const [setupSecret, setSetupSecret] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [verifyInput, setVerifyInput] = useState('');
  const [plainBackupCodes, setPlainBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testCode, setTestCode] = useState('');
  const [savingGovernance, setSavingGovernance] = useState(false);
  const [pendingAction, setPendingAction] = useState<'DISABLE' | 'REGENERATE' | null>(null);
  const [stepUpConfirmCode, setStepUpConfirmCode] = useState('');

  const emitSecurityAudit = (action: string, details: string) => {
    void logAuditEvent({
      actorId: user.uid,
      actorName: user.displayName || user.email,
      actorRole: user.role,
      action,
      targetCollection: 'userSecurity',
      targetId: user.uid,
      details,
    }).catch(() => {});
  };

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const data = await getUserSecuritySettings(user.uid);
      if (active) {
        setSec(data);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user.uid]);

  const startEnrollment = async () => {
    setBusy(true);
    try {
      const secret = generateBase32Secret(20);
      const uri = buildOtpAuthUri({ secret, accountEmail: user.email });
      const dataUrl = await generateQrDataUrl(uri);
      setSetupSecret(secret);
      setQrUrl(dataUrl);
      setVerifyInput('');
      setPlainBackupCodes([]);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate authenticator QR.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupSecret) return;
    setBusy(true);
    try {
      const ok = await verifyTotpCode(setupSecret, verifyInput);
      if (!ok) {
        notify('Invalid 6-digit authenticator code. Check device time and try again.', 'error');
        return;
      }
      const { plainCodes, hashedCodes } = await generateBackupCodes(8);
      const payload = {
        totpEnabled: true,
        totpSecret: setupSecret,
        backupCodeHashes: hashedCodes,
        enforceForSensitiveActions: true,
        lastVerifiedAt: new Date().toISOString(),
      };
      await saveUserSecuritySettings(user.uid, payload);
      markTwoFactorSessionVerified(user.uid);
      clearTwoFactorFailures(user.uid);
      const saved: UserSecuritySettings = { uid: user.uid, ...payload };
      setSec(saved);
      setPlainBackupCodes(plainCodes);
      setSetupSecret('');
      setQrUrl('');
      setVerifyInput('');
      onSecurityUpdated?.(saved);
      emitSecurityAudit('TWO_FACTOR_ENABLED', `Enabled RFC 6238 TOTP 2FA with 8 hashed backup codes for ${user.email}`);
      notify('Authenticator App 2FA enabled with 8 single-use backup codes.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to enable 2FA.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const verifyStepUpForAction = async (candidate: string): Promise<{ ok: boolean; remainingHashes?: string[] }> => {
    if (!sec?.totpSecret) return { ok: false };
    const lock = getTwoFactorLockoutState(user.uid);
    if (lock.remainingSeconds > 0) {
      notify(`Too many failed codes. Wait ${lock.remainingSeconds}s before retrying.`, 'error');
      return { ok: false };
    }
    const okTotp = await verifyTotpCode(sec.totpSecret, candidate);
    if (okTotp) {
      clearTwoFactorFailures(user.uid);
      return { ok: true };
    }
    const backup = await verifyAndConsumeBackupCode(candidate, sec.backupCodeHashes || []);
    if (backup.matched) {
      clearTwoFactorFailures(user.uid);
      return { ok: true, remainingHashes: backup.remainingHashes };
    }
    const nextLock = recordTwoFactorFailure(user.uid);
    emitSecurityAudit('TWO_FACTOR_VERIFY_FAILED', `Failed step-up verification attempt #${nextLock.attempts} for ${user.email}`);
    notify(
      nextLock.remainingSeconds > 0
        ? `Invalid code. Temporarily locked for ${nextLock.remainingSeconds}s.`
        : 'Invalid 6-digit authenticator code or backup code.',
      'error'
    );
    return { ok: false };
  };

  const handleConfirmPendingAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction || !sec?.totpEnabled || !sec.totpSecret) return;
    setBusy(true);
    try {
      const check = await verifyStepUpForAction(stepUpConfirmCode);
      if (!check.ok) return;

      if (pendingAction === 'REGENERATE') {
        const { plainCodes, hashedCodes } = await generateBackupCodes(8);
        const payload = {
          totpEnabled: true,
          totpSecret: sec.totpSecret,
          backupCodeHashes: hashedCodes,
          enforceForSensitiveActions: sec.enforceForSensitiveActions,
          lastVerifiedAt: new Date().toISOString(),
        };
        await saveUserSecuritySettings(user.uid, payload);
        markTwoFactorSessionVerified(user.uid);
        const saved = { uid: user.uid, ...payload };
        setSec(saved);
        setPlainBackupCodes(plainCodes);
        onSecurityUpdated?.(saved);
        emitSecurityAudit('TWO_FACTOR_BACKUP_REGENERATED', `Regenerated 8 single-use backup codes for ${user.email}`);
        notify('Generated 8 fresh single-use backup codes (previous codes invalidated).', 'success');
      } else {
        await saveUserSecuritySettings(user.uid, {
          totpEnabled: false,
          totpSecret: '',
          backupCodeHashes: [],
          enforceForSensitiveActions: false,
        });
        clearTwoFactorSession(user.uid);
        const disabledState: UserSecuritySettings = {
          uid: user.uid,
          totpEnabled: false,
          totpSecret: '',
          backupCodeHashes: [],
          enforceForSensitiveActions: false,
        };
        setSec(disabledState);
        setPlainBackupCodes([]);
        onSecurityUpdated?.(disabledState);
        emitSecurityAudit('TWO_FACTOR_DISABLED', `Disabled TOTP 2FA after step-up confirmation for ${user.email}`);
        notify('Two-Factor Authentication turned off for this account.', 'info');
      }
      setPendingAction(null);
      setStepUpConfirmCode('');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to complete 2FA update.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTestVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sec?.totpSecret) return;
    const okTotp = await verifyTotpCode(sec.totpSecret, testCode);
    if (okTotp) {
      notify('Authenticator 6-digit code verified cleanly.', 'success');
      setTestCode('');
      return;
    }
    const backup = await verifyAndConsumeBackupCode(testCode, sec.backupCodeHashes || []);
    if (backup.matched) {
      await saveUserSecuritySettings(user.uid, {
        totpEnabled: sec.totpEnabled,
        totpSecret: sec.totpSecret,
        backupCodeHashes: backup.remainingHashes,
        enforceForSensitiveActions: sec.enforceForSensitiveActions,
        lastVerifiedAt: new Date().toISOString(),
      });
      setSec((prev) =>
        prev ? { ...prev, backupCodeHashes: backup.remainingHashes } : prev
      );
      setTestCode('');
      notify(
        `Backup code accepted & consumed (${backup.remainingHashes.length} remaining).`,
        'success'
      );
      return;
    }
    notify('Code did not match current TOTP step or unused backup codes.', 'error');
  };

  const downloadBackupCodes = () => {
    if (plainBackupCodes.length === 0) return;
    const text = [
      'EduPulse Two-Factor Authentication Backup Codes',
      `Account: ${user.email}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      ...plainBackupCodes.map((c, idx) => `${idx + 1}. ${c}`),
      '',
      'Each code works once if your Authenticator app is unavailable.',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edupulse-backup-codes-${user.email.split('@')[0]}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const toggleRequireStaff2FA = async () => {
    if (user.role !== 'MANAGER') return;
    setSavingGovernance(true);
    try {
      const next = !Boolean(systemSettings?.requireTwoFactorForStaff);
      await setDoc(
        doc(db, 'systemSettings', 'governance'),
        {
          ...(!systemSettings?.schoolName
            ? { schoolName: (user.schoolName || 'EduPulse Platform').slice(0, 120) }
            : {}),
          ...(!systemSettings?.domain
            ? { domain: (user.orgDomain || user.email.split('@')[1] || 'edupulse.edu').slice(0, 80) }
            : {}),
          requireTwoFactorForStaff: next,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      notify(
        next
          ? 'Staff & Administrator 2FA policy enabled campus-wide.'
          : 'Staff & Administrator 2FA requirement set to optional.',
        'success'
      );
      emitSecurityAudit(
        'TWO_FACTOR_POLICY_UPDATED',
        `Set campus Staff & Admin 2FA requirement to ${next ? 'REQUIRED' : 'OPTIONAL'}`
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update 2FA policy.', 'error');
    } finally {
      setSavingGovernance(false);
    }
  };

  return (
    <div className="glass-card space-y-4 p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <MemphisIllustration
            scene="two_factor"
            portalRole={user.role}
            className="hidden h-16 w-28 shrink-0 sm:block"
            imgClassName="h-full w-full object-cover"
          />
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Smartphone className={`h-4 w-4 ${palette.primaryText}`} />
              <span>SSO + Two-Factor Authentication (TOTP &amp; Backup Codes)</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Pair Google Authenticator, Microsoft Authenticator, or 1Password with your Google/Microsoft SSO login.
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
            sec?.totpEnabled
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          {sec?.totpEnabled ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          <span>{loading ? 'Checking...' : sec?.totpEnabled ? '2FA Active' : '2FA Not Enrolled'}</span>
        </span>
      </div>

      {user.role === 'MANAGER' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
          <div>
            <div className="font-bold text-slate-900 dark:text-white">
              Campus Governance: Require 2FA for Staff &amp; Administrators
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Prompts Teachers and Admins without TOTP enrolled to complete 2FA setup on sign-in.
            </div>
          </div>
          <button
            type="button"
            disabled={savingGovernance}
            onClick={() => void toggleRequireStaff2FA()}
            className={`rounded-xl px-3.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
              systemSettings?.requireTwoFactorForStaff
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {savingGovernance
              ? 'Saving...'
              : systemSettings?.requireTwoFactorForStaff
              ? 'Required (ON)'
              : 'Optional (OFF)'}
          </button>
        </div>
      )}

      {!sec?.totpEnabled && !setupSecret && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="max-w-xl text-slate-600 dark:text-slate-300">
            Protect grades, private family notes, fee ledgers, and admin approvals with RFC 6238 6-digit TOTP codes and 8 SHA-256 recovery codes.
          </div>
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => void startEnrollment()}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{busy ? 'Preparing QR...' : 'Set Up Authenticator App'}</span>
          </button>
        </div>
      )}

      {setupSecret && (
        <form
          onSubmit={handleConfirmEnrollment}
          className="grid gap-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4 sm:grid-cols-12 dark:border-blue-900/50 dark:bg-blue-950/20"
        >
          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-3.5 sm:col-span-4 dark:border-slate-800">
            {qrUrl && (
              <img
                src={qrUrl}
                alt="Authenticator TOTP QR code"
                className="h-44 w-44 rounded-lg object-contain"
              />
            )}
            <span className="mt-2 text-[10px] font-medium text-slate-500">
              Scan with Authenticator App
            </span>
            {qrUrl && (
              <button
                type="button"
                onClick={() => {
                  downloadPngDataUrl(qrUrl, `edupulse-2fa-qr-${user.email.split('@')[0]}.png`);
                  notify('Authenticator QR saved as PNG.', 'success');
                }}
                className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[#0E2646] hover:underline cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span>Download QR</span>
              </button>
            )}
          </div>
          <div className="space-y-3 sm:col-span-8">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">
                Step 1: Scan QR or Copy Manual Setup Key
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                <code className="truncate font-mono text-[11px] text-slate-800 dark:text-slate-200">
                  {setupSecret}
                </code>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(setupSecret);
                      setCopiedSecret(true);
                      window.setTimeout(() => setCopiedSecret(false), 2000);
                    } catch {
                      notify('Copy manually from the key field.', 'info');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {copiedSecret ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-bold text-slate-900 dark:text-white">
                Step 2: Enter 6-Digit Code to Activate
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  maxLength={6}
                  className="w-36 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={busy || verifyInput.length !== 6}
                  className={`rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {busy ? 'Verifying...' : 'Verify & Enable 2FA'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetupSecret('');
                    setQrUrl('');
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {sec?.totpEnabled && (
        <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">
                Authenticator App Verified ({sec.backupCodeHashes.length} backup codes remaining)
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {sec.lastVerifiedAt
                  ? `Last verified: ${sec.lastVerifiedAt.slice(0, 16).replace('T', ' ')}`
                  : 'Protected session active'}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingAction('REGENERATE');
                  setStepUpConfirmCode('');
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Regenerate Backup Codes</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingAction('DISABLE');
                  setStepUpConfirmCode('');
                }}
                className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300"
              >
                Disable 2FA
              </button>
            </div>
          </div>

          {pendingAction && (
            <form
              onSubmit={handleConfirmPendingAction}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 dark:border-amber-900/50 dark:bg-amber-950/30"
            >
              <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                Confirm your current 6-digit TOTP or backup code to{' '}
                {pendingAction === 'DISABLE' ? 'disable 2FA' : 'regenerate backup codes'}:
              </span>
              <input
                autoFocus
                value={stepUpConfirmCode}
                onChange={(e) => setStepUpConfirmCode(e.target.value)}
                placeholder="123456 or XXXX-XXXX"
                className="w-44 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-amber-800 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy || !stepUpConfirmCode.trim()}
                className="rounded-lg bg-amber-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {busy ? 'Confirming...' : 'Confirm Action'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingAction(null);
                  setStepUpConfirmCode('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Cancel
              </button>
            </form>
          )}

          <form onSubmit={handleTestVerification} className="flex flex-wrap items-center gap-2 pt-1">
            <input
              value={testCode}
              onChange={(e) => setTestCode(e.target.value)}
              placeholder="Test 6-digit TOTP or backup code"
              className="w-56 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={!testCode.trim()}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              Test Code
            </button>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              Verified sessions automatically expire after 8 hours.
            </span>
          </form>
        </div>
      )}

      {plainBackupCodes.length > 0 && (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-amber-900 dark:text-amber-200">
                Save Your 8 One-Time Backup Codes (Shown Once)
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Store these offline. Only SHA-256 hashes are stored in EduPulse.
              </p>
            </div>
            <button
              type="button"
              onClick={downloadBackupCodes}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download .txt</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {plainBackupCodes.map((code) => (
              <div
                key={code}
                className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-center font-mono text-xs font-bold text-slate-900 dark:border-amber-900/50 dark:bg-slate-950 dark:text-white"
              >
                {code}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const TwoFactorStepUpModal: React.FC<{
  user: UserProfile;
  security: UserSecuritySettings;
  palette: RolePalette;
  onVerified: (updatedSecurity?: UserSecuritySettings) => void;
  onSignOut: () => void;
}> = ({ user, security, palette, onVerified, onSignOut }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(() => getTwoFactorLockoutState(user.uid).remainingSeconds);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const id = window.setInterval(() => {
      setLockSeconds(getTwoFactorLockoutState(user.uid).remainingSeconds);
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockSeconds, user.uid]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const lock = getTwoFactorLockoutState(user.uid);
    if (lock.remainingSeconds > 0) {
      setLockSeconds(lock.remainingSeconds);
      setError(`Too many failed attempts. Please wait ${lock.remainingSeconds}s before trying again.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const okTotp = await verifyTotpCode(security.totpSecret, code);
      if (okTotp) {
        clearTwoFactorFailures(user.uid);
        markTwoFactorSessionVerified(user.uid);
        onVerified({ ...security, lastVerifiedAt: new Date().toISOString() });
        return;
      }
      const backup = await verifyAndConsumeBackupCode(code, security.backupCodeHashes || []);
      if (backup.matched) {
        clearTwoFactorFailures(user.uid);
        await saveUserSecuritySettings(user.uid, {
          totpEnabled: security.totpEnabled,
          totpSecret: security.totpSecret,
          backupCodeHashes: backup.remainingHashes,
          enforceForSensitiveActions: security.enforceForSensitiveActions,
          lastVerifiedAt: new Date().toISOString(),
        });
        markTwoFactorSessionVerified(user.uid);
        void logAuditEvent({
          actorId: user.uid,
          actorName: user.displayName || user.email,
          actorRole: user.role,
          action: 'TWO_FACTOR_BACKUP_USED',
          targetCollection: 'userSecurity',
          targetId: user.uid,
          details: `Consumed single-use backup code (${backup.remainingHashes.length} remaining) for ${user.email}`,
        }).catch(() => {});
        onVerified({
          ...security,
          backupCodeHashes: backup.remainingHashes,
          lastVerifiedAt: new Date().toISOString(),
        });
        return;
      }
      const nextLock = recordTwoFactorFailure(user.uid);
      setLockSeconds(nextLock.remainingSeconds);
      void logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName || user.email,
        actorRole: user.role,
        action: 'TWO_FACTOR_VERIFY_FAILED',
        targetCollection: 'userSecurity',
        targetId: user.uid,
        details: `Failed 2FA step-up attempt #${nextLock.attempts} for ${user.email}`,
      }).catch(() => {});
      setError(
        nextLock.remainingSeconds > 0
          ? `Too many failed codes. Locked for ${nextLock.remainingSeconds}s.`
          : 'Invalid 6-digit authenticator code or backup code.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleVerify}
        className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-3">
          <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white ${palette.primaryBg}`}>
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Two-Factor Authentication Check
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {user.email}
            </p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Enter the 6-digit code from your Authenticator app or one of your saved 8-character backup codes to unlock your portal.
        </p>
        <input
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="6-digit code or XXXX-XXXX"
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-center font-mono text-base tracking-widest dark:border-slate-700 dark:bg-slate-950"
        />
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
            {error}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Sign Out
          </button>
          <button
            type="submit"
            disabled={busy || lockSeconds > 0 || !code.trim()}
            className={`rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            {lockSeconds > 0 ? `Retry in ${lockSeconds}s` : busy ? 'Verifying...' : 'Unlock Portal'}
          </button>
        </div>
      </form>
    </div>
  );
};
