import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  GraduationCap,
  Headphones,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Mail,
  MessageSquare,
  MessagesSquare,
  PenTool,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { evaluatePasswordPolicy } from '../utils/passwordPolicy';
import {
  validateSignupPolicyConsent,
  type PublicInfoPageId,
} from '../utils/sitePages';

export type AuthTabMode = 'signin' | 'signup' | 'forgot';

interface PreLandingViewProps {
  isSignedIn: boolean;
  userDisplayName?: string | null;
  userEmail?: string | null;
  isAuthLoading?: boolean;
  authError?: string | null;
  defaultRememberMe?: boolean;
  onEnterHub: (targetSection?: 'library' | 'feedback') => void;
  onSignIn: (params: {
    email: string;
    password: string;
    rememberMe: boolean;
  }) => Promise<void>;
  onSignUp: (params: {
    displayName: string;
    email: string;
    password: string;
    rememberMe: boolean;
  }) => Promise<void>;
  onForgotPassword: (email: string) => Promise<void>;
  onOpenInfoPage: (page: PublicInfoPageId) => void;
  onClearAuthError?: () => void;
}

export function PreLandingView({
  isSignedIn,
  userDisplayName,
  userEmail,
  isAuthLoading = false,
  authError = null,
  defaultRememberMe = true,
  onEnterHub,
  onSignIn,
  onSignUp,
  onForgotPassword,
  onOpenInfoPage,
  onClearAuthError,
}: PreLandingViewProps) {
  const [authTab, setAuthTab] = useState<AuthTabMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(defaultRememberMe);
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);

  const policy = useMemo(
    () => evaluatePasswordPolicy(password, { email }),
    [password, email],
  );

  const activeError = localError || authError;

  const switchTab = (next: AuthTabMode) => {
    setAuthTab(next);
    setLocalError(null);
    setResetSentEmail(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    onClearAuthError?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearAuthError?.();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (authTab === 'forgot') {
      try {
        await onForgotPassword(trimmedEmail);
        setResetSentEmail(trimmedEmail);
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : 'Could not send password reset email.',
        );
      }
      return;
    }

    if (authTab === 'signin') {
      if (!password) {
        setLocalError('Please enter your account password.');
        return;
      }
      await onSignIn({
        email: trimmedEmail,
        password,
        rememberMe,
      });
      return;
    }

    // Create Account (strict strong password policy enforced)
    if (displayName.trim().length < 2) {
      setLocalError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!policy.isValid) {
      setLocalError(policy.firstError || 'Please meet all strong password requirements.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match. Please re-enter to confirm.');
      return;
    }
    const consentError = validateSignupPolicyConsent(acceptedPolicies);
    if (consentError) {
      setLocalError(consentError);
      return;
    }

    await onSignUp({
      displayName: displayName.trim(),
      email: trimmedEmail,
      password,
      rememberMe,
    });
  };

  const scrollToAuthCard = () => {
    const el = document.getElementById('mandatory-auth-card');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const strengthColor =
    policy.score >= 4
      ? 'bg-emerald-600'
      : policy.score === 3
        ? 'bg-sky-600'
        : policy.score === 2
          ? 'bg-amber-500'
          : 'bg-rose-500';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Minimal Brand Top Strip */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
              <GraduationCap className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] sm:text-base font-bold text-slate-900 leading-tight truncate">
                CA Final Revision Hub
              </p>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-tight truncate">
                {SITE_CONFIG.shortTagline}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <nav
              aria-label="Public site links"
              className="hidden sm:flex items-center gap-4 text-xs font-semibold text-slate-600 mr-1"
            >
              <button
                type="button"
                onClick={() => onOpenInfoPage('privacy')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenInfoPage('contact')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
              >
                Contact &amp; FAQ
              </button>
            </nav>

            {isSignedIn ? (
              <button
                type="button"
                onClick={() => onEnterHub('library')}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
                <span>Open Revision Hub</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={scrollToAuthCard}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* Hero Split: Welcome Overview (Left) + Mandatory Password Sign-In Card (Right) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Welcome + Zero-Knowledge Explanation */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-mono font-semibold text-[#2563EB]">
                CA Final Study Workspace · Free Student Edition
              </p>
              {isSignedIn && (userDisplayName || userEmail) && (
                <p className="text-xs text-emerald-700 font-medium">
                  Signed in as {userDisplayName || userEmail}
                </p>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
              Thank you for visiting the CA Final Revision Hub.
            </h1>

            <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600">
              This web app brings together chapter-wise official ICAI study material links,
              revision slide decks, infographics, background audio revisions with queueing, weekly
              MCQ pop quizzes, a descriptive answer lab, and a doubt community into one focused
              workspace.
            </p>

            {/* Zero-Knowledge Password Encryption Explainer */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>Your Password Automatically Protects Your Encrypted Vault</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Sign in with your email and strong password once. Your password automatically
                unlocks your personal AES-256-GCM encryption key in your browser so all saved
                descriptive answers, PDFs, handwritten photos, and AI evaluations are encrypted and
                decrypted silently—without asking for a password again on every upload or view.
              </p>
            </div>

            {/* Subject Coverage Compact Note */}
            <div className="pt-1 flex items-start gap-2.5 text-xs leading-relaxed text-slate-600">
              <BookOpen className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong className="text-slate-900">Current coverage:</strong> Financial Reporting
                (FR), Advanced Audit, and Indirect Taxes (IDT), with Advanced Financial Management
                (AFM) and Direct Taxes (DT) expanding steadily.
              </span>
            </div>
          </div>

          {/* Right Column: Mandatory Email & Password Auth Card */}
          <div
            id="mandatory-auth-card"
            className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.05)] space-y-4"
          >
            {isSignedIn ? (
              <div className="space-y-4 py-2">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900">Session Active</h2>
                    <p className="text-xs text-slate-600 truncate">
                      {userDisplayName || userEmail}
                    </p>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Your account and encrypted vault session are ready. Continue directly into the
                  revision workspace.
                </p>
                <div className="flex flex-col gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onEnterHub('library')}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    <span>Open Revision Hub</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterHub('feedback')}
                    className="w-full px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    Leave Feedback
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Auth Mode Switcher */}
                <div
                  role="tablist"
                  aria-label="Account access"
                  className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl gap-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'signin' || authTab === 'forgot'}
                    onClick={() => switchTab('signin')}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      authTab === 'signin' || authTab === 'forgot'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign In</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'signup'}
                    onClick={() => switchTab('signup')}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      authTab === 'signup'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Create Account</span>
                  </button>
                </div>

                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {authTab === 'signin'
                      ? 'Sign in with Email & Password'
                      : authTab === 'signup'
                        ? 'Create Your Encrypted Account'
                        : 'Reset Your Password'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    {authTab === 'signin'
                      ? 'Password sign-in is required to enter the hub and unlock your encrypted vault.'
                      : authTab === 'signup'
                        ? 'Your strong password secures both your login and your private encrypted files.'
                        : 'We will email you an official Firebase password reset link.'}
                  </p>
                </div>

                {activeError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 leading-relaxed"
                  >
                    {activeError}
                  </div>
                )}

                {resetSentEmail && authTab === 'forgot' && (
                  <div
                    role="status"
                    className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1.5 leading-relaxed"
                  >
                    <p className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      Password reset link sent to {resetSentEmail}
                    </p>
                    <p className="text-emerald-800">
                      Check your inbox (and spam folder), open the reset link to set a new strong
                      password, then return here to sign in.
                    </p>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
                  {authTab === 'signup' && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-slate-700">Full Name</span>
                      <input
                        type="text"
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="e.g. Ansh Jain"
                        maxLength={60}
                        required
                        className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </label>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Email Address</span>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        required
                        className="w-full h-10 pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>
                  </label>

                  {authTab !== 'forgot' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="auth-password-input"
                          className="text-xs font-semibold text-slate-700"
                        >
                          Password
                        </label>
                        {authTab === 'signin' && (
                          <button
                            type="button"
                            onClick={() => switchTab('forgot')}
                            className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <KeyRound
                          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-password-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={
                            authTab === 'signin' ? 'current-password' : 'new-password'
                          }
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            authTab === 'signin'
                              ? 'Enter your password'
                              : 'Create a strong 12+ character password'
                          }
                          required
                          className="w-full h-10 pl-9 pr-10 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Live Strong Password Policy Checklist (Create Account only) */}
                  {authTab === 'signup' && (
                    <div
                      data-testid="password-policy-checklist"
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">
                          Strong Password Policy
                        </span>
                        {password.length > 0 && (
                          <span
                            className={`font-semibold ${
                              policy.score >= 4
                                ? 'text-emerald-700'
                                : policy.score === 3
                                  ? 'text-sky-700'
                                  : policy.score === 2
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                            }`}
                          >
                            {policy.label}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-1 h-1.5">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`rounded-full transition-colors ${
                              policy.score >= step ? strengthColor : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>

                      <ul className="space-y-1 pt-0.5">
                        {policy.checks.map((rule) => (
                          <li
                            key={rule.id}
                            className={`text-[11px] flex items-center gap-1.5 ${
                              rule.passed ? 'text-emerald-700 font-medium' : 'text-slate-500'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                                rule.passed
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-slate-200/80 text-slate-400'
                              }`}
                            >
                              <Check className="w-2.5 h-2.5" aria-hidden="true" />
                            </span>
                            <span>{rule.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {authTab === 'signup' && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Confirm Password
                      </span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        required
                        className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </label>
                  )}

                  {authTab !== 'forgot' && (
                    <label className="flex items-start gap-2.5 pt-0.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                      />
                      <span className="text-xs leading-snug text-slate-600">
                        <strong className="text-slate-900 font-semibold">
                          Remember me on this device
                        </strong>{' '}
                        — stay signed in and keep your encrypted vault unlocked automatically on
                        this browser. Uncheck on shared computers.
                      </span>
                    </label>
                  )}

                  {authTab === 'signup' && (
                    <label className="flex items-start gap-2.5 pt-0.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={acceptedPolicies}
                        onChange={(e) => setAcceptedPolicies(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                      />
                      <span className="text-xs leading-snug text-slate-600">
                        I have read and agree to the{' '}
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.preventDefault();
                            onOpenInfoPage('privacy');
                          }}
                          className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                        >
                          Privacy Policy
                        </button>{' '}
                        (AES-256 encrypted vault, zero retention after deletion, never used for AI
                        training) and{' '}
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.preventDefault();
                            onOpenInfoPage('terms');
                          }}
                          className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                        >
                          Terms of Use
                        </button>
                        .
                      </span>
                    </label>
                  )}

                  {authTab === 'forgot' && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] leading-relaxed text-amber-900 space-y-1.5">
                      <p>
                        <strong>Previously used Google Sign-In?</strong> Request a reset link for
                        that same email to set a password while keeping all your quizzes, doubts,
                        and admin access.
                      </p>
                      <p>
                        <strong>Zero-knowledge vault note:</strong> After signing in with your new
                        password, enter your saved <strong>Recovery Key</strong> (or previous
                        password) once to keep all older encrypted PDFs and answers accessible.
                      </p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isAuthLoading}
                    className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors shadow-xs disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
                  >
                    {isAuthLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>
                          {authTab === 'signin'
                            ? 'Signing in & unlocking vault...'
                            : authTab === 'signup'
                              ? 'Creating encrypted account...'
                              : 'Sending reset link...'}
                        </span>
                      </>
                    ) : authTab === 'signin' ? (
                      <>
                        <LogIn className="w-4 h-4" aria-hidden="true" />
                        <span>Sign In &amp; Unlock Vault</span>
                      </>
                    ) : authTab === 'signup' ? (
                      <>
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        <span>Create Account</span>
                      </>
                    ) : (
                      <>
                        <Mail className="w-4 h-4" aria-hidden="true" />
                        <span>Send Password Reset Link</span>
                      </>
                    )}
                  </button>

                  {authTab === 'forgot' && (
                    <button
                      type="button"
                      onClick={() => switchTab('signin')}
                      className="w-full py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Back to Sign In
                    </button>
                  )}
                </form>
              </>
            )}
          </div>
        </section>

        {/* Feature Highlights */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </span>
              <h2 className="text-base font-bold text-slate-900">Now Live on the App</h2>
            </div>
            <ul className="space-y-3 text-sm leading-relaxed text-slate-600">
              <li className="flex items-start gap-2.5">
                <Headphones className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Audio Revisions &amp; Queue:</strong> Listen to
                  chapter audio overviews in the background at 1.5x default speed while reading
                  slides or notes, and queue multiple chapters back-to-back.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ClipboardCheck
                  className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-slate-900">Weekly Pop Quizzes:</strong> Attempt date-wise
                  (calendar), chapter-wise, or random MCQ quizzes with a 2 min/question timer,
                  question review remarks, and saved progress in your account.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <MessagesSquare
                  className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-slate-900">Doubt Community:</strong> Post chapter-wise CA
                  Final doubts, discuss concepts with peers, and read verified resolutions.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <PenTool className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Descriptive Answer Lab:</strong> Draft
                  structured answers with tables, PVF/PVAF calculator &amp; saved variables—or
                  upload handwritten PDFs/images for AI evaluation and automatic end-to-end
                  encrypted vault storage.
                </span>
              </li>
            </ul>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                </span>
                <h2 className="text-base font-bold text-slate-900">Zero-Knowledge Privacy</h2>
              </div>
              <p className="text-sm leading-relaxed text-slate-600">
                Your descriptive answers, working notes, uploaded PDFs, and handwritten page photos
                are encrypted inside your browser with{' '}
                <strong className="text-slate-900">AES-256-GCM</strong> before leaving your device.
              </p>
              <p className="text-sm leading-relaxed text-slate-600">
                Only your account password (or your personal one-time Recovery Key) can unwrap your
                vault key—neither other students nor the site administrator can read or open your
                uploaded files.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-start gap-2.5 text-xs leading-relaxed text-slate-500">
              <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong className="text-slate-700">Your Feedback Matters:</strong> Once signed in,
                share general feedback or submit private chapter-wise suggestions directly to the
                admin.
              </span>
            </div>
          </div>
        </section>

        {/* Important Disclaimer (preserving user's exact disclaimer copy) */}
        <section
          aria-label="Important study disclaimer"
          className="bg-amber-50/90 border border-amber-200 rounded-2xl p-5 sm:p-6 flex items-start gap-3.5"
        >
          <span className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-amber-950">Important Disclaimer</h2>
            <p className="text-sm leading-relaxed text-amber-900/90">
              Official ICAI study modules and Audit bare standards are copyrighted by ICAI and are{' '}
              <strong>not hosted on this website</strong>—those links redirect directly to official{' '}
              <span className="font-mono">icai.org</span> pages. This website does not copy or
              reproduce ICAI content. Not affiliated with or endorsed by ICAI. All revision slides,
              infographics, audio overviews, quizzes, and notes hosted here are personal study notes
              created with the help of AI and may contain occasional errors or omissions. They
              should <strong>not</strong> be solely relied upon for CA Final exam preparation—please
              use them strictly for <strong>quick revision purposes</strong> alongside official ICAI
              study material.
            </p>
          </div>
        </section>
      </main>

      {/* Public Footer with Legal & Contact Links */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p className="font-medium text-slate-700 text-center sm:text-left">
            {SITE_CONFIG.siteName} · Co-developed by{' '}
            <span className="font-semibold text-slate-900">{SITE_CONFIG.maintainerName}</span> and{' '}
            <span className="font-semibold text-slate-900">Gemini AI</span>.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-medium">
            <button
              type="button"
              onClick={() => onOpenInfoPage('privacy')}
              className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onOpenInfoPage('terms')}
              className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Terms &amp; Disclaimer
            </button>
            <button
              type="button"
              onClick={() => onOpenInfoPage('contact')}
              className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Contact Us &amp; FAQ
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
