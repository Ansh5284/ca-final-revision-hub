import React from 'react';
import { CheckCircle2, Clock, Eye, Play, RotateCcw, Sparkles } from 'lucide-react';
import type { DescriptiveQuestion } from '../types/archive';
import type { QuestionVaultStatusInfo } from '../utils/descriptiveDashboard';
import { STANDARD_MINUTES_PER_MARK } from '../utils/descriptiveEngine';
import { formatIsoDateReadable } from '../utils/quizCalendar';

interface DescriptiveHubQuestionRowProps {
  question: DescriptiveQuestion;
  statusInfo: QuestionVaultStatusInfo;
  isChecked: boolean;
  showDate?: boolean;
  onToggleSelect: (questionId: string) => void;
  onPracticeFresh: (question: DescriptiveQuestion) => void;
  onOpenSaved: (question: DescriptiveQuestion, statusInfo: QuestionVaultStatusInfo, openReportTab: boolean) => void;
  onAnalyzeSaved: (question: DescriptiveQuestion, statusInfo: QuestionVaultStatusInfo) => void;
}

export const DescriptiveHubQuestionRow: React.FC<DescriptiveHubQuestionRowProps> = ({
  question,
  statusInfo,
  isChecked,
  showDate = false,
  onToggleSelect,
  onPracticeFresh,
  onOpenSaved,
  onAnalyzeSaved,
}) => {
  const mins = Math.round(question.marks * STANDARD_MINUTES_PER_MARK);
  const modeLabel =
    statusInfo.mode === 'pdf'
      ? 'Saved PDF'
      : statusInfo.mode === 'images'
        ? 'Saved Photos'
        : 'Saved Answer';

  return (
    <div
      className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
        isChecked ? 'bg-[#EFF6FF]/60' : 'hover:bg-slate-50/70'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <input
          type="checkbox"
          aria-label={`Select ${question.questionRef || question.title}`}
          checked={isChecked}
          onChange={() => onToggleSelect(question.id)}
          className="mt-1 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer shrink-0"
        />
        <div className="space-y-1 min-w-0">
          {/* Top quiet metadata line (zero pills) */}
          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-mono font-bold text-slate-900">
              {question.questionRef || 'Q1'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-600">
              {question.marks}M ({mins}m)
            </span>
            {showDate && question.sourceTestDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {formatIsoDateReadable(question.sourceTestDate)}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            {statusInfo.status === 'evaluated' ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 font-mono tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Evaluated · {statusInfo.awardedMarks}/{statusInfo.totalMarks ?? question.marks}
              </span>
            ) : statusInfo.status === 'saved_pending' ? (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {statusInfo.metadataLocked ? 'Saved in Vault (Locked)' : `${modeLabel} · Pending AI`}
              </span>
            ) : (
              <span className="text-slate-500">Unanswered</span>
            )}
          </div>

          <h4 className="text-sm font-semibold text-slate-900 leading-snug">
            {question.title}
          </h4>
          {question.standardRef && (
            <p className="text-xs text-slate-500 truncate">{question.standardRef}</p>
          )}
        </div>
      </div>

      {/* Contextual Actions */}
      <div className="flex flex-wrap items-center gap-2 shrink-0 pl-7 sm:pl-0">
        {statusInfo.status === 'evaluated' ? (
          <>
            <button
              type="button"
              onClick={() => onOpenSaved(question, statusInfo, true)}
              className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Review Report
            </button>
            <button
              type="button"
              onClick={() => onPracticeFresh(question)}
              className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reattempt
            </button>
          </>
        ) : statusInfo.status === 'saved_pending' ? (
          <>
            <button
              type="button"
              onClick={() => onAnalyzeSaved(question, statusInfo)}
              className="px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Analyze AI
            </button>
            <button
              type="button"
              onClick={() => onOpenSaved(question, statusInfo, false)}
              className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg whitespace-nowrap cursor-pointer transition-colors"
            >
              Open Saved
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onPracticeFresh(question)}
            className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            Practice ({mins}m)
          </button>
        )}
      </div>
    </div>
  );
};
