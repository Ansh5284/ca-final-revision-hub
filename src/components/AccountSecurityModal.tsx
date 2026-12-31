import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { evaluatePasswordPolicy } from '../utils/passwordPolicy';
import { validateAccountDeletionConfirmation } from '../utils/sitePages';

interface AccountSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  userDisplayName?: string | null;
  vaultUnlocked: boolean;
  vaultKeySource: 'memory' | 'indexeddb' | null;
  onOpenVaultUnlock: () => void;
  onForgetDeviceKey: () => Promise<void>;
  onChangePassword: (params: {
    currentPassword: string;
    newPassword: string;
    rememberOnDevice: boolean;
  }) => Promise<void>;
  onDeleteAccount: (currentPassword: string) => Promise<void>;
  onOpenPrivacyPolicy?: () => void;
}

export const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({
  isOpen,
  onClose,
  userEmail,
  userDisplayName,
  vaultUnlocked,
  vaultKeySource,
  onOpenVaultUnlock,
  onForgetDeviceKey,
  onChangePassword,
  onDeleteAccount,
  onOpenPrivacyPolicy,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberOnDevice, setRememberOnDevice] = useState(vaultKeySource === 'indexeddb');
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Collapsible permanent account & data deletion controls
  const [deleteZoneOpen, setDeleteZoneOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const policy = useMemo(
    () => evaluatePasswordPolicy(newPassword, { email: userEmail }),
    [newPassword, userEmail],
  );

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (!policy.isValid) {
      setError(policy.firstError || 'New password does not meet the strong password policy.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Choose a new password that differs from your current password.');
      return;
    }

    setBusy(true);
    try {
      await onChangePassword({
        currentPassword,
        newPassword,
        rememberOnDevice,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(
        'Password updated and your encrypted vault key was seamlessly re-wrapped. All existing saved answers, PDFs, and images remain accessible.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgetDevice = async () => {
    setForgetting(true);
    setError(null);
    try {
      await onForgetDeviceKey();
      setRememberOnDevice(false);
      setSuccessMsg(
        'Removed the remembered encryption key from this device. Your current tab remains unlocked until closed or signed out.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear remembered key.');
    } finally {
      setForgetting(false);
    }
  };

  const handlePermanentDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);

    const validationErr = validateAccountDeletionConfirmation({
      currentPassword: deletePassword,
      confirmPhrase: deleteConfirmText,
    });
    if (validationErr) {
      setDeleteError(validationErr);
      return;
    }

    setDeletingAccount(true);
    try {
      await onDeleteAccount(deletePassword);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Could not delete account right now. Please verify your password and try again.',
      );
      setDeletingAccount(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account & Encryption Security"
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Account &amp; Vault Security</h2>
              <p className="text-[11px] text-slate-500">
                {userDisplayName ? `${userDisplayName} · ` : ''}
                {userEmail}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close security modal"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Vault Status Card */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-700" />
                Zero-Knowledge AES-256-GCM Vault
              </span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                  vaultUnlocked
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {vaultUnlocked ? 'Unlocked' : 'Locked'}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-600">
              {vaultUnlocked
                ? vaultKeySource === 'indexeddb'
                  ? 'Your non-extractable encryption key is remembered on this device for seamless uploads and viewing.'
                  : 'Your encryption key is active in memory for this browser tab only.'
                : 'Confirm your password once to unlock automatic encryption and viewing.'}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {!vaultUnlocked && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenVaultUnlock();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Unlock Vault Now
                </button>
              )}
              {vaultKeySource === 'indexeddb' && (
                <button
                  type="button"
                  disabled={forgetting}
                  onClick={() => void handleForgetDevice()}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {forgetting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Forget Key on This Device
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Change Password Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Change Password (Preserves Encrypted Vault)
              </h3>
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showPasswords ? 'Hide' : 'Show'}</span>
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Current Password</span>
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter your current password"
                className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">New Strong Password</span>
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="12+ chars with upper, lower, number & symbol"
                className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </label>

            {newPassword.length > 0 && (
              <ul className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                {policy.checks.map((rule) => (
                  <li
                    key={rule.id}
                    className={`text-[11px] flex items-center gap-1.5 ${
                      rule.passed ? 'text-emerald-700 font-medium' : 'text-slate-500'
                    }`}
                  >
                    <Check
                      className={`w-3 h-3 shrink-0 ${
                        rule.passed ? 'text-emerald-600' : 'text-slate-300'
                      }`}
                    />
                    <span>{rule.label}</span>
                  </li>
                ))}
              </ul>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Confirm New Password</span>
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberOnDevice}
                onChange={(e) => setRememberOnDevice(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#2563EB]"
              />
              <span>Keep vault unlocked on this device after password change</span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={busy || deletingAccount}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                <span>Update Password &amp; Re-Wrap Vault</span>
              </button>
            </div>
          </form>

          {/* Self-Service Permanent Account & Data Erasure (Zero Retention) */}
          <div className="pt-4 border-t border-slate-200">
            <button
              type="button"
              aria-expanded={deleteZoneOpen}
              onClick={() => {
                setDeleteZoneOpen((prev) => !prev);
                setDeleteError(null);
              }}
              className="w-full flex items-center justify-between gap-2 text-left text-xs font-bold text-rose-700 hover:text-rose-800 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Delete Account &amp; Permanently Erase All Stored Data</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 transition-transform ${deleteZoneOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {deleteZoneOpen && (
              <form
                onSubmit={handlePermanentDeleteAccount}
                className="mt-3 p-4 rounded-xl bg-rose-50/80 border border-rose-200 space-y-3"
              >
                <p className="text-xs leading-relaxed text-rose-900">
                  This permanently erases your Firebase account, every encrypted PDF, handwritten
                  image, descriptive answer, AI report, MCQ quiz attempt, wrapped vault keyring, and
                  local device key. <strong>Zero copies are retained after deletion.</strong>{' '}
                  {onOpenPrivacyPolicy && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPrivacyPolicy();
                      }}
                      className="underline font-semibold hover:text-rose-950 cursor-pointer"
                    >
                      Read Privacy Policy
                    </button>
                  )}
                </p>

                {deleteError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-white border border-rose-300 text-xs font-medium text-rose-800"
                  >
                    {deleteError}
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-rose-950">Current Password</span>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="Confirm your current password"
                    disabled={deletingAccount}
                    className="w-full h-9 px-3 text-xs bg-white border border-rose-200 rounded-lg text-slate-900 focus:outline-none focus:border-rose-500"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-rose-950">
                    Type <span className="font-mono">DELETE</span> to confirm permanent erasure
                  </span>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    disabled={deletingAccount}
                    className="w-full h-9 px-3 text-xs font-mono bg-white border border-rose-200 rounded-lg text-slate-900 focus:outline-none focus:border-rose-500"
                  />
                </label>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={deletingAccount}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    {deletingAccount ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {deletingAccount
                        ? 'Erasing Vault & Account...'
                        : 'Permanently Delete My Account'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
