import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Headphones,
  Loader2,
  LogIn,
  MessageSquare,
  MessagesSquare,
  PenTool,
} from 'lucide-react';

interface PreLandingViewProps {
  isSignedIn: boolean;
  userDisplayName?: string | null;
  isAuthLoading?: boolean;
  authError?: string | null;
  onSignInOrEnter: (targetSection?: 'library' | 'feedback') => void;
}

export function PreLandingView({
  isSignedIn,
  userDisplayName,
  isAuthLoading = false,
  authError = null,
  onSignInOrEnter,
}: PreLandingViewProps) {
  const primaryLabel = isAuthLoading
    ? 'Signing in...'
    : isSignedIn
      ? 'Open Revision Hub'
      : 'Sign in on the app';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Minimal Brand Top Strip */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
              <GraduationCap className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] sm:text-base font-bold text-slate-900 leading-tight truncate">
                CA Final Revision Hub
              </p>
              <p className="text-[11px] sm:text-xs text-slate-500 leading-tight truncate">
                Beta Mode · Active Testing
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isAuthLoading}
            onClick={() => onSignInOrEnter('library')}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            {isAuthLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : isSignedIn ? (
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            ) : (
              <LogIn className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{primaryLabel}</span>
          </button>
        </div>
      </header>

      {/* Main Welcome Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        {authError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm font-medium text-rose-800"
          >
            {authError}
          </div>
        )}

        {/* 1 & 2: Thank You + General Overview + Beta Notice */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-mono font-semibold text-[#2563EB]">
              Welcome · Beta Release (Under Active Testing)
            </p>
            {isSignedIn && userDisplayName && (
              <p className="text-xs text-emerald-700 font-medium">
                Signed in as {userDisplayName}
              </p>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
            Thank you for visiting the CA Final Revision Hub.
          </h1>
          <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600">
            This web app brings together chapter-wise official ICAI study material links, revision
            slide decks, infographics, background audio revisions with queueing, weekly MCQ pop
            quizzes, and a doubt community into one view-only revision workspace. Sign in with your
            Google account to access the revision library, save quiz progress, and participate in
            discussions.
          </p>
        </section>

        {/* 3 & 4: Now Live Features + Subject Coverage */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Now Implemented on the App */}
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
                <ClipboardCheck className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Weekly Pop Quizzes:</strong> Attempt date-wise
                  (calendar), chapter-wise, or random MCQ quizzes with a 2 min/question timer,
                  question review remarks, and saved progress in your account.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <MessagesSquare className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Doubt Community:</strong> Post chapter-wise
                  CA Final doubts, discuss concepts with peers, and read verified resolutions.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <PenTool className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="text-slate-900">Descriptive Answer Lab:</strong> Draft
                  structured answers with tables, PVF/PVAF calculator &amp; saved variables—or
                  upload handwritten PDFs/images for AI evaluation and private end-to-end encrypted
                  vault storage.
                </span>
              </li>
            </ul>
          </div>

          {/* Subject Coverage & Next Up */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" aria-hidden="true" />
                </span>
                <h2 className="text-base font-bold text-slate-900">Current Subject Coverage</h2>
              </div>
              <p className="text-sm leading-relaxed text-slate-600">
                Right now, the library primarily covers{' '}
                <strong className="text-slate-900">Financial Reporting (FR)</strong>,{' '}
                <strong className="text-slate-900">Advanced Audit</strong>, and{' '}
                <strong className="text-slate-900">Indirect Taxes (IDT)</strong>.
              </p>
              <p className="text-sm leading-relaxed text-slate-600">
                <strong className="text-slate-900">Advanced Financial Management (AFM)</strong> and{' '}
                <strong className="text-slate-900">Direct Taxes (DT)</strong> are being expanded
                gradually.
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 text-xs leading-relaxed text-slate-500">
              <strong className="text-slate-700">Privacy note:</strong> Saved descriptive scripts,
              PDFs, and handwritten photos are encrypted in your browser so only your email and
              passphrase can open them.
            </div>
          </div>
        </section>

        {/* 5: Important Disclaimer */}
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
              Official ICAI study modules are copyrighted by ICAI and are{' '}
              <strong>not hosted on this website</strong>—module links redirect directly to official{' '}
              <span className="font-mono">icai.org</span> pages. This website does not copy or reporoduce ICAI content 
              . Not affiliated with or endorsed by ICAI. All revision slides, infographics,
              audio overviews, quizzes, and notes hosted here are personal study notes created with
              the help of AI and may contain occasional errors or omissions. They should{' '}
              <strong>not</strong> be solely relied upon for CA Final exam preparation—please use
              them strictly for <strong>quick revision purposes</strong> alongside official ICAI
              study material.
            </p>
          </div>
        </section>

        {/* 7: Feedback Request + Primary Actions */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-start gap-3.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">Your Feedback Matters</h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Sign in to access the full revision hub, share general feedback, or submit private
                chapter-wise suggestions directly to the admin.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isAuthLoading}
              onClick={() => onSignInOrEnter('feedback')}
              className="px-4 py-2.5 rounded-lg text-sm font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              Leave Feedback
            </button>
            <button
              type="button"
              disabled={isAuthLoading}
              onClick={() => onSignInOrEnter('library')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shadow-xs disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              {isAuthLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : isSignedIn ? (
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              ) : (
                <LogIn className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{primaryLabel}</span>
            </button>
          </div>
        </section>
      </main>

      {/* 8: Explicit Credit Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <p className="font-medium text-slate-700">
            Co-developed by <span className="font-semibold text-slate-900">Ansh Jain</span> and{' '}
            <span className="font-semibold text-slate-900">Gemini AI</span>.
          </p>
          <p>CA Final Revision Hub · View-Only Beta</p>
        </div>
      </footer>
    </div>
  );
}
