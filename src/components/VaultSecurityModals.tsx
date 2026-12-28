import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';

interface EmailVerificationGateProps {
  email: string;
  displayName?: string | null;
  onCheckVerified: () => Promise<boolean>;
  onResendEmail: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const EmailVerificationGate: React.FC<EmailVerificationGateProps> = ({
  email,
  displayName,
  onCheckVerified,
  onResendEmail,
  onSignOut,
}) => {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleCheck = async () => {
    setChecking(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const verified = await onCheckVerified();
      if (!verified) {
        setErrorMessage(
          'Your email is still not marked as verified yet. Open the verification link in your inbox, then click this button again.',
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not verify status. Please try again.',
      );
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onResendEmail();
      setStatusMessage(`A fresh verification link was sent to ${email}.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not resend verification email right now.',
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">CA Final Revision Hub</p>
            <p className="text-xs text-slate-500">One-time email verification required</p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#EFF6FF] border border-blue-200 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Mail className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
            <span>Verify your email to activate your vault</span>
          </div>
          <p className="text-xs leading-relaxed text-slate-700">
            {displayName ? `Hi ${displayName}, we ` : 'We '}sent a verification link to{' '}
            <strong className="text-slate-900">{email}</strong>. Click the link in your inbox (check
            Spam/Promotions too), then continue below.
          </p>
        </div>

        {statusMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
            {errorMessage}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheck()}
            className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {checking ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>I&apos;ve Verified My Email — Continue</span>
          </button>

          <button
            type="button"
            disabled={resending}
            onClick={() => void handleResend()}
            className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {resending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Resend Verification Email</span>
          </button>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full py-2 text-xs font-medium text-slate-500 hover:text-rose-600 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out and use another email</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface RecoveryKeyBackupModalProps {
  recoveryKey: string;
  userEmail: string;
  onConfirmSaved: () => void;
}

export const RecoveryKeyBackupModal: React.FC<RecoveryKeyBackupModalProps> = ({
  recoveryKey,
  userEmail,
  onConfirmSaved,
}) => {
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored; user can select text directly
    }
  };

  const handleDownload = () => {
    const content = [
      'CA Final Revision Hub — Encrypted Vault Recovery Key',
      '====================================================',
      `Account Email: ${userEmail}`,
      `Generated On:  ${new Date().toISOString()}`,
      '',
      `RECOVERY KEY:  ${recoveryKey}`,
      '',
      'KEEP THIS FILE SAFE AND PRIVATE.',
      'Your descriptive answers, PDFs, and handwritten photos are encrypted end-to-end.',
      'If you ever reset a forgotten password via email, enter this Recovery Key once',
      'to reconnect your new password to all your previously saved encrypted files.',
      'Neither the server nor the administrator has a copy of this key.',
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CA-Final-Hub-Vault-Recovery-Key.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Save Your Vault Recovery Key"
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 space-y-5"
      >
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              Save Your One-Time Vault Recovery Key
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">
              Your encrypted vault is now linked automatically to your login password—you will not
              be asked for a password again when uploading or viewing answers.
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 text-white space-y-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Personal Recovery Key (Shown Only Once)
          </p>
          <p className="font-mono text-base sm:text-lg font-bold tracking-wider text-emerald-300 select-all break-all">
            {recoveryKey}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Key'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .txt Backup</span>
            </button>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Why this matters:</strong> If you ever forget your password and use the email
            reset link, this Recovery Key lets you unlock all previously saved encrypted PDFs and
            handwritten photos. Keep it in a password manager or safe folder.
          </span>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
          />
          <span>I have copied or downloaded my Recovery Key and stored it safely.</span>
        </label>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={!confirmed}
            onClick={onConfirmSaved}
            className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
          >
            Continue to Revision Hub
          </button>
        </div>
      </div>
    </div>
  );
};

interface VaultUnlockOrRecoveryModalProps {
  mode: 'session_unlock' | 'password_reset_recovery';
  userEmail: string;
  onUnlockWithCurrentPassword: (password: string, rememberOnDevice: boolean) => Promise<void>;
  onRecoverVault: (params: {
    recoveryMode: 'recovery_key' | 'previous_password';
    recoverySecret: string;
    newLoginPassword?: string;
    rememberOnDevice: boolean;
  }) => Promise<void>;
  onResetFreshVaultKey: (newLoginPassword: string | undefined, rememberOnDevice: boolean) => Promise<void>;
  hasPendingNewPassword: boolean;
  onClose?: () => void;
}

export const VaultUnlockOrRecoveryModal: React.FC<VaultUnlockOrRecoveryModalProps> = ({
  mode,
  userEmail,
  onUnlockWithCurrentPassword,
  onRecoverVault,
  onResetFreshVaultKey,
  hasPendingNewPassword,
  onClose,
}) => {
  const [passwordInput, setPasswordInput] = useState('');
  const [recoveryMethod, setRecoveryMethod] = useState<'recovery_key' | 'previous_password'>(
    'recovery_key',
  );
  const [recoverySecret, setRecoverySecret] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [rememberOnDevice, setRememberOnDevice] = useState(true);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSessionUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput) {
      setError('Enter your account password to unlock your encrypted vault.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onUnlockWithCurrentPassword(passwordInput, rememberOnDevice);
      setPasswordInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock vault with that password.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoverySecret.trim()) {
      setError(
        recoveryMethod === 'recovery_key'
          ? 'Enter your 24-character Recovery Key.'
          : 'Enter your previous login password.',
      );
      return;
    }
    if (!hasPendingNewPassword && !newPasswordConfirm) {
      setError('Enter your new current account password so we can link your vault to it.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onRecoverVault({
        recoveryMode: recoveryMethod,
        recoverySecret: recoverySecret.trim(),
        newLoginPassword: hasPendingNewPassword ? undefined : newPasswordConfirm,
        rememberOnDevice,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vault recovery failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFreshReset = async () => {
    if (!hasPendingNewPassword && !newPasswordConfirm) {
      setError('Enter your current account password first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onResetFreshVaultKey(
        hasPendingNewPassword ? undefined : newPasswordConfirm,
        rememberOnDevice,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset vault key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          mode === 'session_unlock' ? 'Unlock Encrypted Vault' : 'Reconnect Encrypted Vault'
        }
        className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              {mode === 'session_unlock' ? (
                <Lock className="w-4 h-4" />
              ) : (
                <ShieldAlert className="w-4 h-4" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {mode === 'session_unlock'
                  ? 'Confirm Password to Unlock Vault'
                  : 'Reconnect Vault After Password Reset'}
              </h3>
              <p className="text-[11px] text-slate-500">{userEmail}</p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              aria-label="Close modal"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {error}
          </div>
        )}

        {mode === 'session_unlock' ? (
          <form onSubmit={handleSessionUnlock} className="space-y-3.5">
            <p className="text-xs leading-relaxed text-slate-600">
              Because &ldquo;Remember me on this device&rdquo; was off when you signed in, your
              encryption key was cleared when the page reloaded. Confirm your account password once
              to unlock automatic encryption &amp; decryption.
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Account Password</span>
              <input
                type="password"
                autoFocus
                autoComplete="current-password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter your login password"
                className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberOnDevice}
                onChange={(e) => setRememberOnDevice(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#2563EB]"
              />
              <span>Remember vault unlock on this device</span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Later
                </button>
              )}
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                <span>Unlock Vault</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-600">
              Your login password was recently reset via email. Enter your saved{' '}
              <strong>Recovery Key</strong> (or your previous password) once to re-link your new
              password to all previously encrypted answers, PDFs, and images.
            </p>

            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => {
                  setRecoveryMethod('recovery_key');
                  setRecoverySecret('');
                  setError(null);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  recoveryMethod === 'recovery_key'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Use Recovery Key
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoveryMethod('previous_password');
                  setRecoverySecret('');
                  setError(null);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  recoveryMethod === 'previous_password'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Use Previous Password
              </button>
            </div>

            <form onSubmit={handleRecoverySubmit} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  {recoveryMethod === 'recovery_key'
                    ? '24-Character Recovery Key'
                    : 'Previous Account Password'}
                </span>
                <input
                  type={recoveryMethod === 'recovery_key' ? 'text' : 'password'}
                  value={recoverySecret}
                  onChange={(e) => setRecoverySecret(e.target.value)}
                  placeholder={
                    recoveryMethod === 'recovery_key'
                      ? 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX'
                      : 'Enter your old password'
                  }
                  className="w-full h-10 px-3 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </label>

              {!hasPendingNewPassword && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Current (New) Account Password
                  </span>
                  <input
                    type="password"
                    value={newPasswordConfirm}
                    onChange={(e) => setNewPasswordConfirm(e.target.value)}
                    placeholder="Enter the new password you signed in with"
                    className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  />
                </label>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberOnDevice}
                  onChange={(e) => setRememberOnDevice(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Remember vault unlock on this device</span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Re-Link Existing Encrypted Vault</span>
              </button>
            </form>

            {/* Escape hatch if user lost both old password and Recovery Key */}
            <div className="pt-3 border-t border-slate-200 space-y-2">
              {!showResetConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(true)}
                  className="text-xs text-slate-500 hover:text-rose-700 underline cursor-pointer"
                >
                  Lost both your old password and Recovery Key? Start fresh with a new vault key
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                  <p className="text-[11px] leading-relaxed text-rose-900">
                    <strong>Warning:</strong> Generating a fresh vault key will allow all future
                    uploads to encrypt automatically, but older vault entries encrypted with your
                    lost key cannot be decrypted.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleFreshReset()}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      Confirm Fresh Vault Key
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowResetConfirm(false)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
