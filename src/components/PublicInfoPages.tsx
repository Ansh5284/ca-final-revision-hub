import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  FileText,
  GraduationCap,
  HelpCircle,
  Lock,
  Mail,
  MessageSquare,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { buildContactMailtoHref, type PublicInfoPageId } from '../utils/sitePages';

interface PublicInfoPagesProps {
  activePage: PublicInfoPageId;
  isSignedIn: boolean;
  onSelectPage: (page: PublicInfoPageId) => void;
  onBack: () => void;
  onOpenSecurity?: () => void;
  onOpenFeedback?: () => void;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'free-access',
    question: 'Is CA Final Revision Hub free to use?',
    answer:
      'Yes. The revision library, audio revision queue, MCQ pop quizzes, doubt community, and descriptive answer lab are free for CA Final students. Creating an email-verified account simply secures your personal quiz progress and end-to-end encrypted descriptive vault.',
  },
  {
    id: 'vault-privacy',
    question: 'Can the site administrator or other students view my uploaded PDFs or handwritten answers?',
    answer:
      'No. Every descriptive answer, working-note table, uploaded PDF, handwritten page photo, and saved AI report is encrypted inside your browser using AES-256-GCM before it is uploaded to Cloud Firestore. Only your account password (or your personal one-time Recovery Key) can unwrap your Master Vault Key—neither other students nor the site administrator can open or decrypt your files.',
  },
  {
    id: 'no-ai-training',
    question: 'Are my uploaded answer PDFs or handwritten pages ever used to train AI models?',
    answer:
      'No. When you click Analyze with AI or Batch AI Analysis, your submission is sent over HTTPS strictly to evaluate your answer against the CA Final marking rubric and return immediate feedback. We do not store unencrypted copies on our API proxy and never retain or use student submissions to train AI models.',
  },
  {
    id: 'delete-data',
    question: 'How do I permanently delete my uploaded files or my entire account?',
    answer:
      'You can delete individual encrypted vault entries directly inside the Descriptive Lab at any time. To permanently erase everything—all encrypted PDFs/images, quiz attempts, pending reports, your wrapped vault keyring, and your login account—open Account Security from the top bar and use the "Delete Account & All Stored Data" section. Deleted items are removed immediately with zero hidden retention.',
  },
  {
    id: 'icai-redirects',
    question: 'Why do ICAI Study Modules and Audit Bare Standards open on icai.org?',
    answer:
      'Official ICAI study modules and Audit bare standards are copyrighted publications of the Institute of Chartered Accountants of India (ICAI). To strictly respect ICAI copyright, those files are never hosted or reproduced here; clicking them opens the official icai.org resource page directly.',
  },
  {
    id: 'forgot-password',
    question: 'What happens if I forget my password—will I lose my encrypted vault?',
    answer:
      'Because the vault is truly zero-knowledge, resetting a forgotten password alone cannot unlock older encrypted files. When you sign in after a password reset, enter your saved one-time Recovery Key (or your previous password) once to seamlessly re-wrap your vault key and keep every older file accessible.',
  },
];

export function PublicInfoPages({
  activePage,
  isSignedIn,
  onSelectPage,
  onBack,
  onOpenSecurity,
  onOpenFeedback,
}: PublicInfoPagesProps) {
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>(FAQ_ITEMS[0].id);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SITE_CONFIG.supportEmail);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2200);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; mailto remains active
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSignedIn ? 'Back to Hub' : 'Back to Sign In'}</span>
            </button>
            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="text-sm font-bold text-slate-900 truncate">
                {SITE_CONFIG.siteName}
              </span>
            </div>
          </div>

          <nav
            aria-label="Legal and contact pages"
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
          >
            {(
              [
                { id: 'privacy', label: 'Privacy Policy' },
                { id: 'terms', label: 'Terms & Disclaimer' },
                { id: 'contact', label: 'Contact & FAQ' },
              ] as const
            ).map((tab) => {
              const isActive = activePage === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    onSelectPage(tab.id);
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {activePage === 'privacy' && (
          <article className="space-y-6">
            <header className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-[#2563EB]">
                  Privacy Policy · Version {SITE_CONFIG.policyVersion}
                </span>
                <span>Last Updated: {SITE_CONFIG.policyEffectiveDate}</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                Privacy Policy &amp; Data Protection Commitment
              </h1>

              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600">
                {SITE_CONFIG.siteName} is built for CA Final students with privacy by design. Your
                personal answer scripts, uploaded PDFs, handwritten photos, and AI evaluations are
                end-to-end encrypted inside your browser, never used to train AI models, and
                permanently erased whenever you choose to delete them.
              </p>

              {/* Plain-Language Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Lock className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>Zero-Knowledge AES-256</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Uploaded PDFs, handwritten photos, and descriptive answers are encrypted on your
                    device before storage. Neither admins nor peers can read them.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                    <span>Never Used for AI Training</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Answers submitted for AI evaluation are processed solely to generate your rubric
                    score and are never retained or used to train AI models.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/90 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Trash2 className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                    <span>Zero Retention After Delete</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Delete any saved file or your entire account at any time. Deleted ciphertext and
                    records are erased permanently with no hidden backup retention.
                  </p>
                </div>
              </div>
            </header>

            <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] text-sm leading-relaxed text-slate-600">
              <div className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  1. End-to-End Encrypted Private Vault (PDFs, Images &amp; Written Answers)
                </h2>
                <p>
                  When you save a descriptive answer, calculation table, uploaded PDF, handwritten
                  page photo, or AI evaluation report to your Private Vault, your browser encrypts
                  both the JSON payload and every binary attachment chunk locally using{' '}
                  <strong className="text-slate-900">AES-256-GCM</strong> (Web Crypto API) before
                  transmitting anything to Cloud Firestore.
                </p>
                <p>
                  Your unique Master Vault Key is wrapped using a key derived from your account
                  password (PBKDF2-SHA256) and separately wrapped with your personal one-time
                  Recovery Key. Firestore security rules enforce strict owner-only access on{' '}
                  <span className="font-mono text-xs text-slate-800">vaultKeyrings</span>,{' '}
                  <span className="font-mono text-xs text-slate-800">descriptiveSubmissions</span>,
                  and <span className="font-mono text-xs text-slate-800">encryptedChunks</span>—even
                  the site administrator has zero read access to your vault documents and cannot
                  decrypt your uploaded PDFs or images.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  2. Strict No-AI-Training &amp; On-Demand Evaluation Policy
                </h2>
                <p>
                  Using AI evaluation in the Descriptive Lab is completely optional and initiated
                  only when you explicitly request single-question or batch analysis. When
                  triggered, your answer text or uploaded PDF/page images are sent over an
                  authenticated HTTPS connection to our evaluation proxy solely to invoke the Google
                  Gemini API and return your marking-scheme rubric score and feedback.
                </p>
                <p>
                  Our evaluation proxy is stateless: it does{' '}
                  <strong className="text-slate-900">
                    not write your uploaded PDFs, photos, or answers to disk or server logs
                  </strong>
                  . We never sell, share, repurpose, or retain your submissions for training
                  artificial intelligence or machine-learning models.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  3. User Deletion Controls &amp; Zero Post-Deletion Retention
                </h2>
                <p>You remain in full control of everything you store on {SITE_CONFIG.siteName}:</p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong className="text-slate-900">Item-level deletion:</strong> Delete any
                    individual saved answer, PDF, or handwritten image set directly inside the
                    Descriptive Lab. Every associated encrypted binary chunk and metadata document
                    is permanently removed from Firestore immediately.
                  </li>
                  <li>
                    <strong className="text-slate-900">Quiz progress deletion:</strong> Delete
                    in-progress drafts or completed MCQ attempts from your account whenever you
                    wish.
                  </li>
                  <li>
                    <strong className="text-slate-900">Full account &amp; data erasure:</strong>{' '}
                    Signed-in users can permanently delete their account and all private data at any
                    time from{' '}
                    {isSignedIn && onOpenSecurity ? (
                      <button
                        type="button"
                        onClick={onOpenSecurity}
                        className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                      >
                        Account &amp; Vault Security
                      </button>
                    ) : (
                      <strong className="text-slate-900">Account &amp; Vault Security</strong>
                    )}
                    . This permanently deletes all your encrypted descriptive submissions and binary
                    chunks, MCQ quiz attempts, pending question reports, wrapped vault keyring,
                    local browser drafts/keys, and Firebase Authentication account.
                  </li>
                </ul>
                <p>
                  <strong className="text-slate-900">No hidden retention:</strong> Once you delete a
                  file or your account, we do not retain shadow copies, soft-deleted archives, or
                  secondary backups of your encrypted files.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  4. Information We Collect &amp; How It Is Used
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong className="text-slate-900">Account information:</strong> Email address,
                    display name, and email verification status managed via Google Firebase
                    Authentication. Used strictly to authenticate you, prevent abuse, and isolate
                    your private records.
                  </li>
                  <li>
                    <strong className="text-slate-900">Study activity:</strong> Private MCQ quiz
                    attempts, saved drafts, and scores stored under your Firebase user ID.
                  </li>
                  <li>
                    <strong className="text-slate-900">Community &amp; feedback content:</strong>{' '}
                    Doubts and replies you intentionally publish in the Doubt Community (visible to
                    signed-in students under your chosen display name), optional chapter-wise
                    suggestions (visible only to the site administrator), and optional feedback
                    submissions.
                  </li>
                  <li>
                    <strong className="text-slate-900">Local browser storage:</strong> Draft answers
                    while typing, background audio playback speed/queue, guided walkthrough
                    completion flags, and—only if you opt into &ldquo;Remember me on this
                    device&rdquo;—a non-extractable WebCrypto vault key stored locally in browser
                    IndexedDB. You can clear this local key anytime from Account Security or by
                    signing out.
                  </li>
                </ul>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  5. Infrastructure Providers &amp; Zero Advertising Trackers
                </h2>
                <p>
                  We do <strong className="text-slate-900">not</strong> sell personal data, display
                  behavioral ads, or embed third-party marketing trackers. We rely strictly on the
                  following core infrastructure services to operate the platform:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong className="text-slate-900">Google Firebase (Auth &amp; Firestore):</strong>{' '}
                    Handles email/password authentication, email verification, password resets, and
                    security-rule-enforced database storage.
                  </li>
                  <li>
                    <strong className="text-slate-900">Google Drive (Public Read-Only Catalog):</strong>{' '}
                    Serves chapter revision slides, infographics, audio overviews, and quiz files.
                  </li>
                  <li>
                    <strong className="text-slate-900">Google Gemini API:</strong> Invoked strictly
                    on demand when you request AI evaluation in the Descriptive Lab.
                  </li>
                </ul>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  6. Your Rights &amp; Privacy Contact
                </h2>
                <p>
                  Consistent with modern data protection principles (including India&apos;s Digital
                  Personal Data Protection Act, 2023), you have the right to access, correct, or
                  permanently delete your stored data, and to withdraw device persistence consent at
                  any time.
                </p>
                <p>
                  If you have any privacy question, wish to report a security issue, or need
                  assistance removing community posts or account records, please contact{' '}
                  <a
                    href={buildContactMailtoHref('Privacy Inquiry — CA Final Revision Hub')}
                    className="font-semibold text-[#2563EB] hover:underline"
                  >
                    {SITE_CONFIG.supportEmail}
                  </a>
                  .
                </p>
              </div>
            </section>
          </article>
        )}

        {activePage === 'terms' && (
          <article className="space-y-6">
            <header className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-[#2563EB]">
                  Terms of Use &amp; Academic Disclaimer
                </span>
                <span>Effective: {SITE_CONFIG.policyEffectiveDate}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                Terms of Use, Copyright &amp; Academic Disclaimer
              </h1>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600">
                By creating an account or using {SITE_CONFIG.siteName}, you agree to these terms
                governing educational usage, copyright boundaries, community conduct, and encrypted
                account security.
              </p>
            </header>

            <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] text-sm leading-relaxed text-slate-600">
              <div className="space-y-2">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>1. Independent Educational Resource (No ICAI Affiliation)</span>
                </h2>
                <p>
                  {SITE_CONFIG.siteName} is an independent student revision platform maintained by{' '}
                  {SITE_CONFIG.maintainerName}. It is{' '}
                  <strong className="text-slate-900">
                    not affiliated with, endorsed by, or sponsored by the Institute of Chartered
                    Accountants of India (ICAI)
                  </strong>
                  .
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>2. Copyright Compliance &amp; Official ICAI Links</span>
                </h2>
                <p>
                  Official ICAI study modules and Audit bare standards are copyrighted by ICAI and
                  are <strong className="text-slate-900">not hosted or reproduced</strong> on this
                  website. All links to official study modules and Audit bare standards redirect
                  directly to official{' '}
                  <span className="font-mono text-xs text-slate-800">icai.org</span> pages. If you
                  believe any hosted revision note or user-posted content inadvertently infringes
                  copyright, email{' '}
                  <a
                    href={buildContactMailtoHref('Copyright / Takedown Notice — CA Final Revision Hub')}
                    className="font-semibold text-[#2563EB] hover:underline"
                  >
                    {SITE_CONFIG.supportEmail}
                  </a>{' '}
                  for prompt review and removal.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  3. Academic Accuracy &amp; AI Evaluation Disclaimer
                </h2>
                <p>
                  Revision slides, infographics, audio overviews, MCQ pop quizzes, descriptive
                  practice prompts, and AI rubric evaluations are supplementary study aids created
                  with the assistance of AI. They may occasionally contain errors, outdated
                  amendments, or omissions. They must{' '}
                  <strong className="text-slate-900">not</strong> be solely relied upon for CA Final
                  examination preparation—always cross-verify critical provisions, Ind AS, SAs, and
                  statutory amendments against official ICAI study material and latest RTPs/MTPs.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  4. Account Security &amp; Recovery Key Responsibility
                </h2>
                <p>
                  You are responsible for keeping your password confidential and saving your
                  one-time Recovery Key in a safe place. Because your Private Vault uses true
                  client-side zero-knowledge encryption, the site administrator cannot reset or
                  recover encrypted vault files if you lose both your password and your Recovery
                  Key.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  5. Acceptable Community Conduct
                </h2>
                <p>
                  When participating in the Doubt Community or submitting question reviews, you
                  agree to remain respectful, stay focused on CA Final academics, avoid posting
                  pirated copyrighted textbooks or personal/sensitive third-party information, and
                  refrain from automated scraping or abuse of API endpoints. Accounts violating
                  these guidelines may have posts moderated or access restricted.
                </p>
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  6. Service Availability
                </h2>
                <p>
                  This platform is provided &ldquo;as is&rdquo; on a best-effort basis without
                  warranties of uninterrupted uptime. Please maintain local copies of any irreplaceable
                  handwritten notes or exam PDFs you upload.
                </p>
              </div>
            </section>
          </article>
        )}

        {activePage === 'contact' && (
          <div className="space-y-6">
            <header className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-[#2563EB]">
                  Contact &amp; Support Center
                </span>
                <span>Typical response time: {SITE_CONFIG.responseWindow}</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                Contact Us &amp; Frequently Asked Questions
              </h1>

              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600">
                Need help with your account, encrypted vault, privacy or data deletion request, or
                have a question about the CA Final revision catalog? Reach out directly below.
              </p>

              {/* Primary Direct Email Card */}
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                    <Mail className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-500">
                      Direct Support &amp; Privacy Email ({SITE_CONFIG.maintainerName})
                    </p>
                    <p className="text-base sm:text-lg font-bold font-mono text-slate-900 break-all">
                      {SITE_CONFIG.supportEmail}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={buildContactMailtoHref('Support Request — CA Final Revision Hub')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Send Email</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyEmail()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedEmail ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Email</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </header>

            {/* Categorized Support Channels */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>Privacy &amp; Data Deletion</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Questions about our AES-256-GCM vault, no-AI-training guarantee, or deleting
                  community posts and account records.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href={buildContactMailtoHref('Privacy / Data Deletion Request')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    Email Privacy Support &rarr;
                  </a>
                  <button
                    type="button"
                    onClick={() => onSelectPage('privacy')}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                  >
                    Read Privacy Policy
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Lock className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Account &amp; Vault Assistance</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Trouble verifying your email, signing in, unlocking your vault, or encountering a
                  bug in Pop Quiz or Descriptive Lab.
                </p>
                <div className="pt-1">
                  <a
                    href={buildContactMailtoHref('Account / Technical Help — CA Final Revision Hub')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    Report a Technical Issue &rarr;
                  </a>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Scale className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  <span>Copyright &amp; Content Notice</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Flag any errata, outdated Ind AS / SA amendments, or submit a copyright takedown
                  inquiry for prompt action.
                </p>
                <div className="pt-1">
                  <a
                    href={buildContactMailtoHref('Copyright / Content Notice — CA Final Revision Hub')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    Send Content Notice &rarr;
                  </a>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <MessageSquare className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>Chapter Requests &amp; Feedback</span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Suggest new chapter summaries, audio revisions, MCQ sets, or website improvements.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {isSignedIn && onOpenFeedback ? (
                    <button
                      type="button"
                      onClick={onOpenFeedback}
                      className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Open In-App Feedback Form &rarr;
                    </button>
                  ) : (
                    <a
                      href={buildContactMailtoHref('Feature / Chapter Suggestion — CA Final Revision Hub')}
                      className="text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      Email a Suggestion &rarr;
                    </a>
                  )}
                </div>
              </div>
            </section>

            {/* Accessible FAQ Accordion */}
            <section
              aria-label="Frequently Asked Questions"
              className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Frequently Asked Questions
                  </h2>
                  <p className="text-xs text-slate-500">
                    Quick answers on encryption, AI evaluation, ICAI links, and account control.
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {FAQ_ITEMS.map((item) => {
                  const isOpen = openFaqId === item.id;
                  return (
                    <div key={item.id} className="py-3.5 first:pt-4 last:pb-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                        className="w-full flex items-center justify-between gap-3 text-left text-sm font-semibold text-slate-900 hover:text-[#2563EB] transition-colors cursor-pointer"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180 text-[#2563EB]' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                      {isOpen && (
                        <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-slate-600 pr-6">
                          {item.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Clean Consistent Footer */}
      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p className="font-medium text-slate-700">
            {SITE_CONFIG.siteName} · Contact:{' '}
            <a
              href={buildContactMailtoHref()}
              className="font-mono text-[#2563EB] hover:underline"
            >
              {SITE_CONFIG.supportEmail}
            </a>
          </p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onSelectPage('privacy')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onSelectPage('terms')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Terms &amp; Disclaimer
            </button>
            <button
              type="button"
              onClick={() => onSelectPage('contact')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Contact Us
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
