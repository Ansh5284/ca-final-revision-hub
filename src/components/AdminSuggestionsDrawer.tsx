import { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Inbox,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { SUBJECT_MAP } from '../config/driveConfig';
import {
  deleteChapterSuggestion,
  fetchChapterSuggestionsForAdmin,
  updateChapterSuggestionStatus,
} from '../services/chapterSuggestionService';
import type {
  ChapterSuggestionRecord,
  ChapterSuggestionStatus,
  SubjectId,
} from '../types/archive';
import { CHAPTER_SUGGESTION_CATEGORY_LABELS } from '../utils/chapterSuggestionValidation';

interface AdminSuggestionsDrawerProps {
  onClose: () => void;
}

export function AdminSuggestionsDrawer({ onClose }: AdminSuggestionsDrawerProps) {
  // Strictly on-demand: NEVER fetched automatically on mount or app load
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<ChapterSuggestionRecord[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ChapterSuggestionStatus | 'all'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleLoad = async (nextSubject: SubjectId | 'all' = subjectFilter) => {
    setIsLoading(true);
    setError(null);
    try {
      const records = await fetchChapterSuggestionsForAdmin({
        subjectFilter: nextSubject,
        maxResults: 100,
      });
      setSuggestions(records);
      setHasLoaded(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load chapter suggestions. Verify your admin sign-in.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateStatus = async (id: string, nextStatus: ChapterSuggestionStatus) => {
    setBusyId(id);
    setError(null);
    try {
      await updateChapterSuggestionStatus(id, nextStatus);
      setSuggestions((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: nextStatus, updatedAtMs: Date.now() } : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update suggestion status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await deleteChapterSuggestion(id);
      setSuggestions((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete suggestion.');
    } finally {
      setBusyId(null);
    }
  };

  const visibleSuggestions = useMemo(() => {
    if (statusFilter === 'all') return suggestions;
    return suggestions.filter((s) => s.status === statusFilter);
  }, [suggestions, statusFilter]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Admin chapter suggestions inbox"
      className="fixed inset-0 z-[950] bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl max-h-[88vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-mono font-semibold text-[#2563EB]">
                ADMIN ONLY · ON-DEMAND FETCH
              </p>
              <h3 className="text-base font-bold text-slate-900 truncate">
                Chapter-Wise Suggestions Inbox
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin suggestions inbox"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Filter & Fetch Bar */}
        <div className="px-5 py-3 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter suggestions by subject"
              value={subjectFilter}
              onChange={(e) => {
                const next = e.target.value as SubjectId | 'all';
                setSubjectFilter(next);
                if (hasLoaded) {
                  void handleLoad(next);
                }
              }}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#2563EB]"
            >
              <option value="all">All Subjects</option>
              {Object.values(SUBJECT_MAP).map((subj) => (
                <option key={subj.id} value={subj.id}>
                  {subj.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter suggestions by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ChapterSuggestionStatus | 'all')}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#2563EB]"
            >
              <option value="all">All Statuses</option>
              <option value="new">New</option>
              <option value="reviewed">Reviewed</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleLoad()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{hasLoaded ? 'Refresh Suggestions' : 'Load Suggestions'}</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3 bg-slate-50/50">
          {error && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          )}

          {!hasLoaded ? (
            <div className="py-12 px-6 text-center space-y-3 bg-white border border-slate-200 rounded-2xl">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] mx-auto flex items-center justify-center">
                <Inbox className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h4 className="text-sm font-bold text-slate-900">
                  Suggestions are loaded only on demand
                </h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Zero Firestore reads are performed until you explicitly fetch chapter suggestions.
                  Click below whenever you want to review new student suggestions.
                </p>
              </div>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void handleLoad()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Load Suggestions Now</span>
              </button>
            </div>
          ) : visibleSuggestions.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-1.5 bg-white border border-slate-200 rounded-2xl">
              <p className="text-sm font-bold text-slate-900">No suggestions match this filter</p>
              <p className="text-xs text-slate-500">
                Try switching the subject or status filter above.
              </p>
            </div>
          ) : (
            visibleSuggestions.map((item) => {
              const subjectLabel = SUBJECT_MAP[item.subjectId]?.shortName || item.subjectId.toUpperCase();
              const isBusy = busyId === item.id;
              return (
                <article
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono font-bold text-[#2563EB]">{subjectLabel}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-slate-700">
                          {CHAPTER_SUGGESTION_CATEGORY_LABELS[item.suggestionCategory]}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`font-mono uppercase font-semibold ${
                            item.status === 'new'
                              ? 'text-amber-700'
                              : item.status === 'reviewed'
                                ? 'text-emerald-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-slate-900">{item.chapterTitle}</h4>
                    </div>

                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {new Date(item.createdAtMs).toLocaleDateString()}
                    </span>
                  </div>

                  <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {item.suggestionText}
                  </p>

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">
                      Submitted by <strong className="text-slate-700">{item.authorName}</strong>
                    </span>

                    <div className="flex items-center gap-1.5">
                      {item.status !== 'reviewed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateStatus(item.id, 'reviewed')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-medium cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mark Reviewed</span>
                        </button>
                      )}
                      {item.status !== 'archived' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateStatus(item.id, 'archived')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Archive</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(item.id)}
                        aria-label="Delete suggestion"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50/70 text-rose-600 hover:bg-rose-100 font-medium cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
