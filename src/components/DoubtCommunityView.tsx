import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { SUBJECTS, SUBJECT_MAP } from '../config/driveConfig';
import { isAdminUser } from '../firebase';
import {
  addReplyToDoubt,
  createDoubt,
  deleteDoubt,
  deleteReply,
  markDoubtResolved,
  reopenDoubtAsAdmin,
  subscribeDoubts,
  subscribeReplies,
  toggleVerifiedAnswerAsAdmin,
} from '../services/doubtService';
import type { SubjectArchive, SubjectId } from '../types/archive';
import {
  DOUBT_LIMITS,
  filterAndSortDoubts,
  sanitizeDisplayName,
  validateDoubtInput,
  validateReplyInput,
  type DoubtRecord,
  type DoubtReplyRecord,
  type DoubtStatus,
} from '../utils/doubtValidation';

interface DoubtCommunityViewProps {
  archives: SubjectArchive[];
  defaultSubjectId: SubjectId;
  communityUser: User | null;
  authReady: boolean;
  onSignInCommunity: () => Promise<void>;
  onSignOutCommunity: () => Promise<void>;
}

const CUSTOM_CHAPTER_VALUE = '__custom__';

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestampMs).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function DoubtCommunityView({
  archives,
  defaultSubjectId,
  communityUser,
  authReady,
  onSignInCommunity,
  onSignOutCommunity,
}: DoubtCommunityViewProps) {
  const [doubts, setDoubts] = useState<DoubtRecord[]>([]);
  const [loadingDoubts, setLoadingDoubts] = useState(true);
  const [doubtsError, setDoubtsError] = useState<string | null>(null);

  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<DoubtStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedDoubtId, setSelectedDoubtId] = useState<string | null>(null);
  const [replies, setReplies] = useState<DoubtReplyRecord[]>([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [repliesError, setRepliesError] = useState<string | null>(null);

  // Auth & action feedback
  const [authBusy, setAuthBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmDeleteDoubtId, setConfirmDeleteDoubtId] = useState<string | null>(null);
  const [confirmDeleteReplyId, setConfirmDeleteReplyId] = useState<string | null>(null);

  // Reply composer
  const [replyBody, setReplyBody] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyFormError, setReplyFormError] = useState<string | null>(null);

  // Ask a Doubt modal
  const [askModalOpen, setAskModalOpen] = useState(false);
  const [draftSubjectId, setDraftSubjectId] = useState<SubjectId>(defaultSubjectId);
  const [draftChapterSelect, setDraftChapterSelect] = useState<string>(CUSTOM_CHAPTER_VALUE);
  const [draftCustomChapter, setDraftCustomChapter] = useState('General / Other Topic');
  const [draftStandardTag, setDraftStandardTag] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftSubmitting, setDraftSubmitting] = useState(false);
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [draftSubmitError, setDraftSubmitError] = useState<string | null>(null);

  const threadPanelRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = useMemo(() => isAdminUser(communityUser), [communityUser]);
  const publicUserName = useMemo(
    () => (communityUser ? sanitizeDisplayName(communityUser.displayName, communityUser.email) : ''),
    [communityUser],
  );

  // Subscribe to public doubts in real time
  useEffect(() => {
    setLoadingDoubts(true);
    setDoubtsError(null);
    const unsub = subscribeDoubts(
      (records) => {
        setDoubts(records);
        setLoadingDoubts(false);
        setDoubtsError(null);
      },
      (msg) => {
        setDoubtsError(msg);
        setLoadingDoubts(false);
      },
    );
    return () => unsub();
  }, []);

  const filteredDoubts = useMemo(
    () =>
      filterAndSortDoubts(doubts, {
        subjectFilter,
        statusFilter,
        searchQuery,
      }),
    [doubts, subjectFilter, statusFilter, searchQuery],
  );

  // Keep selected doubt synchronized with available filtered doubts
  useEffect(() => {
    if (filteredDoubts.length === 0) {
      setSelectedDoubtId(null);
      return;
    }
    if (!selectedDoubtId || !filteredDoubts.some((d) => d.id === selectedDoubtId)) {
      setSelectedDoubtId(filteredDoubts[0].id);
    }
  }, [filteredDoubts, selectedDoubtId]);

  const selectedDoubt = useMemo(
    () => filteredDoubts.find((d) => d.id === selectedDoubtId) || null,
    [filteredDoubts, selectedDoubtId],
  );

  // Subscribe to replies for the currently selected doubt
  useEffect(() => {
    setConfirmDeleteDoubtId(null);
    setConfirmDeleteReplyId(null);
    setReplyFormError(null);
    setActionError(null);

    if (!selectedDoubtId) {
      setReplies([]);
      setLoadingReplies(false);
      setRepliesError(null);
      return;
    }

    setLoadingReplies(true);
    setRepliesError(null);
    const unsub = subscribeReplies(
      selectedDoubtId,
      (records) => {
        setReplies(records);
        setLoadingReplies(false);
        setRepliesError(null);
      },
      (msg) => {
        setRepliesError(msg);
        setLoadingReplies(false);
      },
    );
    return () => unsub();
  }, [selectedDoubtId]);

  // Chapters for the Ask a Doubt subject selector
  const draftSubjectChapters = useMemo(() => {
    const found = archives.find((a) => a.meta.id === draftSubjectId);
    return found ? found.chapters : [];
  }, [archives, draftSubjectId]);

  useEffect(() => {
    if (draftSubjectChapters.length > 0) {
      setDraftChapterSelect(draftSubjectChapters[0].title);
    } else {
      setDraftChapterSelect(CUSTOM_CHAPTER_VALUE);
      setDraftCustomChapter('General / Other Topic');
    }
  }, [draftSubjectId, draftSubjectChapters]);

  // Close Ask modal on Escape
  useEffect(() => {
    if (!askModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !draftSubmitting) {
        setAskModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [askModalOpen, draftSubmitting]);

  const openCount = useMemo(() => doubts.filter((d) => d.status === 'open').length, [doubts]);
  const resolvedCount = useMemo(
    () => doubts.filter((d) => d.status === 'resolved').length,
    [doubts],
  );

  const handleSignInClick = async () => {
    setAuthBusy(true);
    setActionError(null);
    try {
      await onSignInCommunity();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Sign-in could not be completed. Please try again.',
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOutClick = async () => {
    setAuthBusy(true);
    setActionError(null);
    try {
      await onSignOutCommunity();
    } catch {
      setActionError('Could not sign out right now. Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOpenAskModal = () => {
    setDraftSubjectId(subjectFilter === 'all' ? defaultSubjectId : subjectFilter);
    setDraftStandardTag('');
    setDraftTitle('');
    setDraftBody('');
    setDraftErrors({});
    setDraftSubmitError(null);
    setAskModalOpen(true);
  };

  const handleCreateDoubt = async (e: FormEvent) => {
    e.preventDefault();
    if (!communityUser) return;

    const resolvedChapterTitle =
      draftChapterSelect === CUSTOM_CHAPTER_VALUE ? draftCustomChapter : draftChapterSelect;

    const validation = validateDoubtInput({
      subjectId: draftSubjectId,
      chapterTitle: resolvedChapterTitle,
      standardTag: draftStandardTag,
      title: draftTitle,
      body: draftBody,
    });

    if (!validation.valid) {
      setDraftErrors(validation.errors as Record<string, string>);
      return;
    }

    setDraftErrors({});
    setDraftSubmitError(null);
    setDraftSubmitting(true);

    try {
      const newId = await createDoubt(validation.sanitized, communityUser);
      setAskModalOpen(false);
      setSubjectFilter('all');
      setStatusFilter('all');
      setSearchQuery('');
      setSelectedDoubtId(newId);
    } catch (err) {
      setDraftSubmitError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Could not publish your doubt. Please verify you are signed in and try again.',
      );
    } finally {
      setDraftSubmitting(false);
    }
  };

  const handlePostReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!communityUser || !selectedDoubt) return;

    const validation = validateReplyInput(replyBody);
    if (!validation.valid) {
      setReplyFormError(validation.error);
      return;
    }

    setReplyFormError(null);
    setReplySubmitting(true);
    setActionError(null);

    try {
      await addReplyToDoubt(selectedDoubt, validation.sanitized, communityUser);
      setReplyBody('');
    } catch {
      setReplyFormError('Could not post your answer. Please try again.');
    } finally {
      setReplySubmitting(false);
    }
  };

  const handleMarkResolved = async (doubtId: string) => {
    setActionBusyId(`resolve-${doubtId}`);
    setActionError(null);
    try {
      await markDoubtResolved(doubtId);
    } catch {
      setActionError('Could not mark this doubt as resolved.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleReopenDoubt = async (doubtId: string) => {
    setActionBusyId(`reopen-${doubtId}`);
    setActionError(null);
    try {
      await reopenDoubtAsAdmin(doubtId);
    } catch {
      setActionError('Could not reopen this doubt.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmDeleteDoubt = async (doubtId: string) => {
    setActionBusyId(`delete-doubt-${doubtId}`);
    setActionError(null);
    try {
      await deleteDoubt(doubtId);
      setConfirmDeleteDoubtId(null);
      if (selectedDoubtId === doubtId) {
        setSelectedDoubtId(null);
      }
    } catch {
      setActionError('Could not delete this doubt.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleToggleVerified = async (reply: DoubtReplyRecord) => {
    if (!selectedDoubt) return;
    setActionBusyId(`verify-${reply.id}`);
    setActionError(null);
    try {
      await toggleVerifiedAnswerAsAdmin(selectedDoubt.id, reply.id, !reply.isVerifiedAnswer);
    } catch {
      setActionError('Could not update answer verification status.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmDeleteReply = async (replyId: string) => {
    if (!selectedDoubt) return;
    setActionBusyId(`delete-reply-${replyId}`);
    setActionError(null);
    try {
      await deleteReply(selectedDoubt.id, replyId);
      setConfirmDeleteReplyId(null);
    } catch {
      setActionError('Could not delete this reply.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSelectDoubt = (doubtId: string) => {
    setSelectedDoubtId(doubtId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        threadPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const canModifySelectedDoubt =
    Boolean(communityUser && selectedDoubt) &&
    (communityUser!.uid === selectedDoubt!.authorId || isAdmin);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              CA Final Doubt Community
            </h1>
            <span className="text-xs font-medium text-slate-500 font-mono tabular-nums">
              {openCount} open · {resolvedCount} resolved
            </span>
          </div>
          <p className="text-sm text-slate-600 max-w-2xl">
            Ask chapter or standard-specific doubts across FR, AFM, Audit, DT, and IDT, and help
            fellow students with clear peer-reviewed answers. Sign in with your account to post or
            reply.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!authReady ? (
            <span className="text-xs text-slate-400 px-3 py-2">Checking sign-in...</span>
          ) : communityUser ? (
            <>
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <span className="font-semibold text-slate-900 truncate max-w-[160px]">
                  {publicUserName}
                </span>
                {isAdmin && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5">
                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                    Admin
                  </span>
                )}
              </div>
              <button
                type="button"
                data-tour="doubts-ask-btn"
                onClick={handleOpenAskModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Ask a Doubt
              </button>
              <button
                type="button"
                onClick={() => void handleSignOutClick()}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleSignInClick()}
              disabled={authBusy}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              {authBusy ? 'Signing in...' : 'Sign in to Ask or Answer'}
            </button>
          )}
        </div>
      </div>

      {/* Inline Error Alert */}
      {(doubtsError || actionError) && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-sm text-red-800"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{actionError || doubtsError}</span>
          </div>
          {actionError && (
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-700 p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div
        data-tour="doubts-filters"
        className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Subject Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter doubts by subject"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subjectFilter === 'all'}
              onClick={() => setSubjectFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                subjectFilter === 'all'
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              All Subjects
            </button>
            {SUBJECTS.map((subj) => {
              const active = subjectFilter === subj.id;
              return (
                <button
                  key={subj.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubjectFilter(subj.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {subj.shortName}
                </button>
              );
            })}
          </div>

          {/* Status Filter + Inline Doubt Search */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div
              data-tour="doubts-status-filter"
              className="inline-flex self-start sm:self-auto rounded-xl border border-slate-200 bg-slate-50 p-1 shrink-0"
            >
              {(['all', 'open', 'resolved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="relative flex-1 sm:w-72">
              <label htmlFor="doubt-community-search" className="sr-only">
                Search doubts
              </label>
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="doubt-community-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search doubts, chapters, standards..."
                className="w-full h-9 pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear doubt search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      {loadingDoubts ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          Loading community doubts...
        </div>
      ) : filteredDoubts.length === 0 ? (
        <div
          data-tour="doubts-workspace"
          className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-3"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mx-auto">
            <MessageSquare className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            {doubts.length === 0 ? 'No doubts posted yet' : 'No doubts match your current filters'}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {doubts.length === 0
              ? 'Be the first to post a CA Final chapter or standard question. Fellow students and Ansh can reply with clear explanations.'
              : 'Try clearing the search query or switching to All Subjects to browse every open thread.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            {doubts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSubjectFilter('all');
                  setStatusFilter('all');
                  setSearchQuery('');
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors cursor-pointer"
              >
                Reset filters
              </button>
            )}
            {communityUser ? (
              <button
                type="button"
                onClick={handleOpenAskModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Ask the First Doubt
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignInClick()}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                Sign in to Ask
              </button>
            )}
          </div>
        </div>
      ) : (
        <div data-tour="doubts-workspace" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Doubt Feed */}
          <div className="lg:col-span-5 space-y-2.5">
            {filteredDoubts.map((doubt) => {
              const isSelected = doubt.id === selectedDoubt?.id;
              const subj = SUBJECT_MAP[doubt.subjectId];
              return (
                <button
                  key={doubt.id}
                  type="button"
                  onClick={() => handleSelectDoubt(doubt.id)}
                  className={`w-full text-left rounded-2xl border p-4 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2563EB] ${
                    isSelected
                      ? 'bg-[#EFF6FF]/60 border-[#2563EB] shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-[#2563EB] bg-[#EFF6FF] border border-blue-200/70 px-2 py-0.5 rounded-md">
                        {subj?.shortName || doubt.subjectId.toUpperCase()}
                      </span>
                      {doubt.standardTag && (
                        <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded-md truncate max-w-[140px]">
                          {doubt.standardTag}
                        </span>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                        doubt.status === 'resolved' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {doubt.status === 'resolved' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {doubt.status === 'resolved' ? 'Resolved' : 'Open'}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                    {doubt.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                    {doubt.body}
                  </p>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate min-w-0">
                      {doubt.chapterTitle} · <strong className="font-medium text-slate-700">{doubt.authorName}</strong>
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {doubt.replyCount} {doubt.replyCount === 1 ? 'reply' : 'replies'} ·{' '}
                      {formatRelativeTime(doubt.createdAtMs)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column: Active Doubt Thread & Replies */}
          <div ref={threadPanelRef} className="lg:col-span-7">
            {selectedDoubt ? (
              <article className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                {/* Question Header & Body */}
                <div className="p-5 sm:p-6 border-b border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#2563EB] bg-[#EFF6FF] border border-blue-200/70 px-2.5 py-0.5 rounded-md">
                        {SUBJECT_MAP[selectedDoubt.subjectId]?.name || selectedDoubt.subjectId}
                      </span>
                      {selectedDoubt.standardTag && (
                        <span className="text-xs font-mono text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                          {selectedDoubt.standardTag}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                          selectedDoubt.status === 'resolved'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {selectedDoubt.status === 'resolved' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {selectedDoubt.status === 'resolved' ? 'Resolved' : 'Open Doubt'}
                      </span>
                    </div>

                    {/* Author / Admin Controls */}
                    {canModifySelectedDoubt && (
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedDoubt.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => void handleMarkResolved(selectedDoubt.id)}
                            disabled={actionBusyId === `resolve-${selectedDoubt.id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Mark Resolved
                          </button>
                        )}
                        {selectedDoubt.status === 'resolved' && isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleReopenDoubt(selectedDoubt.id)}
                            disabled={actionBusyId === `reopen-${selectedDoubt.id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Reopen
                          </button>
                        )}

                        {confirmDeleteDoubtId === selectedDoubt.id ? (
                          <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                            <button
                              type="button"
                              onClick={() => void handleConfirmDeleteDoubt(selectedDoubt.id)}
                              disabled={actionBusyId === `delete-doubt-${selectedDoubt.id}`}
                              className="text-xs font-semibold text-red-700 hover:text-red-900 px-1.5 py-0.5 cursor-pointer"
                            >
                              Confirm delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDoubtId(null)}
                              className="text-xs text-slate-600 hover:text-slate-900 px-1.5 py-0.5 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDoubtId(selectedDoubt.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-700 text-xs font-medium transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                      {selectedDoubt.title}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        {selectedDoubt.chapterTitle}
                      </span>
                      <span>
                        Asked by{' '}
                        <strong className="font-semibold text-slate-700">
                          {selectedDoubt.authorName}
                        </strong>
                      </span>
                      <span>{formatRelativeTime(selectedDoubt.createdAtMs)}</span>
                    </div>
                  </div>

                  <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words bg-slate-50/70 border border-slate-100 rounded-xl p-4">
                    {selectedDoubt.body}
                  </div>
                </div>

                {/* Replies Section */}
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      Answers &amp; Discussion ({replies.length})
                    </h3>
                  </div>

                  {repliesError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {repliesError}
                    </p>
                  )}

                  {loadingReplies ? (
                    <p className="text-xs text-slate-500 py-4">Loading replies...</p>
                  ) : replies.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-5 text-center text-xs text-slate-500">
                      No answers yet. Share your explanation or standard reference below.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {replies.map((reply) => {
                        const canDeleteReply =
                          Boolean(communityUser) &&
                          (communityUser!.uid === reply.authorId || isAdmin);
                        return (
                          <div
                            key={reply.id}
                            className={`rounded-xl border p-4 space-y-2.5 ${
                              reply.isVerifiedAnswer
                                ? 'bg-emerald-50/50 border-emerald-200'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-semibold text-slate-900">
                                  {reply.authorName}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-500">
                                  {formatRelativeTime(reply.createdAtMs)}
                                </span>
                                {reply.isVerifiedAnswer && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-md">
                                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                                    Verified Answer
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2">
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleVerified(reply)}
                                    disabled={actionBusyId === `verify-${reply.id}`}
                                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 px-2 py-1 rounded-md hover:bg-emerald-100/70 transition-colors cursor-pointer"
                                  >
                                    {reply.isVerifiedAnswer ? 'Unverify' : 'Verify answer'}
                                  </button>
                                )}

                                {canDeleteReply &&
                                  (confirmDeleteReplyId === reply.id ? (
                                    <span className="inline-flex items-center gap-1.5 text-[11px]">
                                      <button
                                        type="button"
                                        onClick={() => void handleConfirmDeleteReply(reply.id)}
                                        disabled={actionBusyId === `delete-reply-${reply.id}`}
                                        className="font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteReplyId(null)}
                                        className="text-slate-500 hover:text-slate-800 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteReplyId(reply.id)}
                                      aria-label="Delete reply"
                                      className="p-1 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  ))}
                              </div>
                            </div>

                            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                              {reply.body}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Reply Composer */}
                  <div className="pt-3 border-t border-slate-200">
                    {selectedDoubt.status === 'resolved' ? (
                      <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                        This doubt is marked as resolved.
                      </p>
                    ) : !communityUser ? (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                        <p className="text-xs text-slate-600">
                          Know the answer or relevant Ind AS / SA / section reference? Sign in to
                          help out.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleSignInClick()}
                          disabled={authBusy}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                        >
                          <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                          Sign in
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={(e) => void handlePostReply(e)} className="space-y-2.5">
                        <label
                          htmlFor="doubt-reply-textarea"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Post your answer as {publicUserName}
                        </label>
                        <textarea
                          id="doubt-reply-textarea"
                          rows={3}
                          value={replyBody}
                          onChange={(e) => {
                            setReplyBody(e.target.value);
                            if (replyFormError) setReplyFormError(null);
                          }}
                          maxLength={DOUBT_LIMITS.replyMax}
                          placeholder="Explain step-by-step or cite the relevant Standard / Section..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 resize-y"
                        />
                        {replyFormError && (
                          <p className="text-xs text-red-600">{replyFormError}</p>
                        )}
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {replyBody.trim().length} / {DOUBT_LIMITS.replyMax} chars
                          </span>
                          <button
                            type="submit"
                            disabled={replySubmitting || replyBody.trim().length < DOUBT_LIMITS.replyMin}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            {replySubmitting ? 'Posting...' : 'Post Answer'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </article>
            ) : null}
          </div>
        </div>
      )}

      {/* Ask a Doubt Modal */}
      {askModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ask-doubt-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget && !draftSubmitting) {
              setAskModalOpen(false);
            }
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 sticky top-0 bg-white">
              <div>
                <h2 id="ask-doubt-modal-title" className="text-base font-bold text-slate-900">
                  Ask a CA Final Doubt
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Posting publicly as <strong className="text-slate-700">{publicUserName}</strong>{' '}
                  (your email is never shown)
                </p>
              </div>
              <button
                type="button"
                onClick={() => !draftSubmitting && setAskModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateDoubt(e)} className="p-5 space-y-4">
              {draftSubmitError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {draftSubmitError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="ask-subject-select"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Subject
                  </label>
                  <select
                    id="ask-subject-select"
                    value={draftSubjectId}
                    onChange={(e) => setDraftSubjectId(e.target.value as SubjectId)}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  >
                    {SUBJECTS.map((subj) => (
                      <option key={subj.id} value={subj.id}>
                        {subj.shortName} — {subj.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ask-standard-input"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Standard / Section <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="ask-standard-input"
                    type="text"
                    value={draftStandardTag}
                    onChange={(e) => setDraftStandardTag(e.target.value)}
                    maxLength={DOUBT_LIMITS.standardMax}
                    placeholder="e.g. Ind AS 115, SA 701, Sec 16"
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="ask-chapter-select"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Chapter / Topic
                </label>
                <select
                  id="ask-chapter-select"
                  value={draftChapterSelect}
                  onChange={(e) => setDraftChapterSelect(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {draftSubjectChapters.map((ch) => (
                    <option key={ch.chapterKey} value={ch.title}>
                      {ch.chapterNumber ? `Ch. ${ch.chapterNumber} — ${ch.title}` : ch.title}
                    </option>
                  ))}
                  <option value={CUSTOM_CHAPTER_VALUE}>General / Other Topic...</option>
                </select>

                {draftChapterSelect === CUSTOM_CHAPTER_VALUE && (
                  <input
                    type="text"
                    value={draftCustomChapter}
                    onChange={(e) => setDraftCustomChapter(e.target.value)}
                    maxLength={DOUBT_LIMITS.chapterMax}
                    placeholder="Enter chapter or topic name"
                    className="mt-2 w-full h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                  />
                )}
                {draftErrors.chapterTitle && (
                  <p className="text-xs text-red-600 mt-1">{draftErrors.chapterTitle}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="ask-title-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Question Summary
                  </label>
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {draftTitle.trim().length} / {DOUBT_LIMITS.titleMax}
                  </span>
                </div>
                <input
                  id="ask-title-input"
                  type="text"
                  value={draftTitle}
                  onChange={(e) => {
                    setDraftTitle(e.target.value);
                    if (draftErrors.title) {
                      setDraftErrors((prev) => ({ ...prev, title: '' }));
                    }
                  }}
                  maxLength={DOUBT_LIMITS.titleMax}
                  placeholder="Concise one-line summary of your doubt"
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
                {draftErrors.title && (
                  <p className="text-xs text-red-600 mt-1">{draftErrors.title}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="ask-body-textarea"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Detailed Question
                  </label>
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {draftBody.trim().length} / {DOUBT_LIMITS.bodyMax}
                  </span>
                </div>
                <textarea
                  id="ask-body-textarea"
                  rows={5}
                  value={draftBody}
                  onChange={(e) => {
                    setDraftBody(e.target.value);
                    if (draftErrors.body) {
                      setDraftErrors((prev) => ({ ...prev, body: '' }));
                    }
                  }}
                  maxLength={DOUBT_LIMITS.bodyMax}
                  placeholder="Share the exact concept, illustration reference, or confusion so others can give a precise answer..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] resize-y"
                />
                {draftErrors.body && (
                  <p className="text-xs text-red-600 mt-1">{draftErrors.body}</p>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAskModalOpen(false)}
                  disabled={draftSubmitting}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={draftSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  {draftSubmitting ? 'Publishing...' : 'Publish Doubt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
