import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, Lightbulb, Loader2, Lock, Send, X } from 'lucide-react';
import { submitChapterSuggestion } from '../services/chapterSuggestionService';
import type { ChapterGroup, ChapterSuggestionCategory } from '../types/archive';
import {
  ALLOWED_SUGGESTION_CATEGORIES,
  CHAPTER_SUGGESTION_CATEGORY_LABELS,
  CHAPTER_SUGGESTION_LIMITS,
} from '../utils/chapterSuggestionValidation';

interface ChapterSuggestionModalProps {
  chapter: ChapterGroup;
  subjectName: string;
  user: User;
  onClose: () => void;
}

export function ChapterSuggestionModal({
  chapter,
  subjectName,
  user,
  onClose,
}: ChapterSuggestionModalProps) {
  const [category, setCategory] = useState<ChapterSuggestionCategory>('missing_topic');
  const [suggestionText, setSuggestionText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await submitChapterSuggestion(user, {
        subjectId: chapter.subjectId,
        chapterKey: chapter.chapterKey,
        chapterTitle: chapter.title,
        suggestionCategory: category,
        suggestionText,
      });
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not send your suggestion right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Suggest improvement for ${chapter.title}`}
      className="fixed inset-0 z-[950] bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
              <Lightbulb className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-mono font-semibold text-[#2563EB] truncate">
                {subjectName} · Chapter Suggestion
              </p>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug line-clamp-2">
                {chapter.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close suggestion modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        {submitted ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h4 className="text-base font-bold text-slate-900">Suggestion sent to admin</h4>
              <p className="text-sm text-slate-600 leading-relaxed">
                Thank you! Your private chapter suggestion for{' '}
                <span className="font-semibold text-slate-800">{chapter.title}</span> has been
                recorded for admin review.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <Lock className="w-3.5 h-3.5 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Private submission — sent directly to the admin inbox only. Suggestions are not
                listed publicly.
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800"
              >
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="chapter-suggestion-category"
                className="block text-xs font-semibold text-slate-700"
              >
                Suggestion Type
              </label>
              <select
                id="chapter-suggestion-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ChapterSuggestionCategory)}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
              >
                {ALLOWED_SUGGESTION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CHAPTER_SUGGESTION_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="chapter-suggestion-text"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Your Suggestion
                </label>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {suggestionText.trim().length} / {CHAPTER_SUGGESTION_LIMITS.suggestionMax}
                </span>
              </div>
              <textarea
                id="chapter-suggestion-text"
                rows={4}
                required
                minLength={CHAPTER_SUGGESTION_LIMITS.suggestionMin}
                maxLength={CHAPTER_SUGGESTION_LIMITS.suggestionMax}
                value={suggestionText}
                onChange={(e) => setSuggestionText(e.target.value)}
                placeholder="Mention missing topics, amendments, errors in slides/notes, or audio requests for this chapter..."
                className="w-full p-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 resize-y"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200/80 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || suggestionText.trim().length < CHAPTER_SUGGESTION_LIMITS.suggestionMin}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{submitting ? 'Sending...' : 'Send Suggestion'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
