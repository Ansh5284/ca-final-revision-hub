import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudCheck,
  Flag,
  ListChecks,
  Maximize2,
  Minimize2,
  Pause,
  PenSquare,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  McqQuestion,
  McqQuiz,
  QuestionIssueCategory,
  QuestionRemarkType,
  QuizEvaluationResult,
  QuizQuestionRemarkRecord,
  QuizQuestionReportRecord,
} from '../types/archive';
import { formatIsoDateReadable } from '../utils/quizCalendar';
import {
  buildQuestionKeyForMcq,
  buildQuestionSnippet,
  QUESTION_ISSUE_CATEGORY_LABELS,
  QUESTION_REMARK_TYPE_LABELS,
  QUESTION_REVIEW_LIMITS,
} from '../utils/quizReviewValidation';
import {
  createWallClockTimer,
  formatElapsedDuration,
  formatTimerClock,
  getDefaultTimerSeconds,
  getRemainingRatio,
  getTimerUrgency,
  parseCustomMinutesToSeconds,
  pauseWallClockTimer,
  readWallClockTimer,
  resetWallClockCountdown,
  resumeWallClockTimer,
  TIMER_LIMITS,
  type WallClockTimerState,
} from '../utils/quizTimer';
import { QuizTimerWidget } from './QuizTimerWidget';

export interface QuestionReportSubmitPayload {
  questionKey: string;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  standardRef: string;
  issueCategory: QuestionIssueCategory;
  concernText: string;
}

export interface AdminDirectRemarkPayload {
  questionKey: string;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  remarkType: QuestionRemarkType;
  remarkText: string;
  isActive: boolean;
}

interface QuizRunnerPanelProps {
  quiz: McqQuiz;
  answers: Record<string, number>;
  result: QuizEvaluationResult | null;
  isSavingDraft: boolean;
  isSubmitting: boolean;
  saveStatusMessage: string | null;
  actionError: string | null;
  isAdmin: boolean;
  remarksByQuestionKey: Record<string, QuizQuestionRemarkRecord>;
  userReportsByQuestionKey: Record<string, QuizQuestionReportRecord[]>;
  onChooseOption: (questionId: string, optionIdx: number) => void;
  onSaveProgress: () => void;
  onSubmitQuiz: () => void;
  onRetakeQuiz: () => void;
  onBackToBrowser: () => void;
  onSubmitQuestionReport: (payload: QuestionReportSubmitPayload) => Promise<void>;
  onWithdrawQuestionReport: (reportId: string) => Promise<void>;
  onSaveAdminRemark: (payload: AdminDirectRemarkPayload) => Promise<void>;
  onDeleteAdminRemark: (questionKey: string) => Promise<void>;
}

type ReviewFilter = 'all' | 'incorrect' | 'unanswered' | 'carveouts' | 'remarks';

interface QuestionBlock {
  key: string;
  kind: 'case_study' | 'standalone';
  caseStudyId?: string;
  caseStudyTitle?: string;
  caseScenario?: string;
  caseTopics?: string[];
  sourceQuizDate?: string;
  items: Array<{ question: McqQuestion; globalIndex: number }>;
}

function groupIntoRenderBlocks(questions: McqQuestion[]): QuestionBlock[] {
  const blocks: QuestionBlock[] = [];

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (q.questionType === 'case_study' && q.caseStudyId) {
      const prev = blocks[blocks.length - 1];
      if (
        prev &&
        prev.kind === 'case_study' &&
        prev.caseStudyId === q.caseStudyId &&
        prev.sourceQuizDate === q.sourceQuizDate
      ) {
        prev.items.push({ question: q, globalIndex: i });
        continue;
      }
      blocks.push({
        key: `cs_${q.sourceQuizDate || ''}_${q.caseStudyId}_${i}`,
        kind: 'case_study',
        caseStudyId: q.caseStudyId,
        caseStudyTitle: q.caseStudyTitle || `Case Study ${q.caseStudyId}`,
        caseScenario: q.caseScenario || '',
        caseTopics: q.caseTopics || [],
        sourceQuizDate: q.sourceQuizDate,
        items: [{ question: q, globalIndex: i }],
      });
    } else {
      blocks.push({
        key: `st_${q.id}_${i}`,
        kind: 'standalone',
        items: [{ question: q, globalIndex: i }],
      });
    }
  }

  return blocks;
}

export function QuizRunnerPanel({
  quiz,
  answers,
  result,
  isSavingDraft,
  isSubmitting,
  saveStatusMessage,
  actionError,
  isAdmin,
  remarksByQuestionKey,
  userReportsByQuestionKey,
  onChooseOption,
  onSaveProgress,
  onSubmitQuiz,
  onRetakeQuiz,
  onBackToBrowser,
  onSubmitQuestionReport,
  onWithdrawQuestionReport,
  onSaveAdminRemark,
  onDeleteAdminRemark,
}: QuizRunnerPanelProps) {
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [collapsedScenarios, setCollapsedScenarios] = useState<Record<string, boolean>>({});
  const [collapsedQuestions, setCollapsedQuestions] = useState<Record<string, boolean>>({});
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Countdown Timer state (defaults to 2 minutes per question)
  const defaultTimerSeconds = getDefaultTimerSeconds(quiz.questions.length);
  const [timerEnabled, setTimerEnabled] = useState(true);
  const [totalTimerSeconds, setTotalTimerSeconds] = useState(defaultTimerSeconds);
  const [remainingSeconds, setRemainingSeconds] = useState(defaultTimerSeconds);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isTimerPaused, setIsTimerPaused] = useState(false);
  const [isCustomDuration, setIsCustomDuration] = useState(false);
  const [mobileTimerOpen, setMobileTimerOpen] = useState(false);
  const [mobileCustomInput, setMobileCustomInput] = useState(
    String(Math.min(TIMER_LIMITS.maxCustomMinutes, Math.max(2, quiz.questions.length * 2))),
  );
  const [mobileCustomError, setMobileCustomError] = useState<string | null>(null);
  const timerStateRef = useRef<WallClockTimerState>(
    createWallClockTimer(defaultTimerSeconds, { running: !result }),
  );

  // Reset timer cleanly when switching to a different quiz
  useEffect(() => {
    const nextDefault = getDefaultTimerSeconds(quiz.questions.length);
    timerStateRef.current = createWallClockTimer(nextDefault, { running: true });
    setTimerEnabled(true);
    setTotalTimerSeconds(nextDefault);
    setRemainingSeconds(nextDefault);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    setIsCustomDuration(false);
    setMobileCustomInput(
      String(Math.min(TIMER_LIMITS.maxCustomMinutes, Math.max(2, quiz.questions.length * 2))),
    );
    setMobileCustomError(null);
  }, [quiz.quizId, quiz.questions.length]);

  // Wall-clock synced ticker so time stays accurate across background tabs, screensaver, and sleep
  useEffect(() => {
    const syncTimer = () => {
      const reading = readWallClockTimer(timerStateRef.current);
      setElapsedSeconds((prev) => (prev === reading.elapsedSeconds ? prev : reading.elapsedSeconds));
      if (timerEnabled) {
        setRemainingSeconds((prev) =>
          prev === reading.remainingSeconds ? prev : reading.remainingSeconds,
        );
      }
    };

    if (result || isTimerPaused) {
      timerStateRef.current = pauseWallClockTimer(timerStateRef.current);
      syncTimer();
      return;
    }

    timerStateRef.current = resumeWallClockTimer(timerStateRef.current);
    syncTimer();

    const intervalId = window.setInterval(syncTimer, 250);
    document.addEventListener('visibilitychange', syncTimer);
    window.addEventListener('focus', syncTimer);
    window.addEventListener('pageshow', syncTimer);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', syncTimer);
      window.removeEventListener('focus', syncTimer);
      window.removeEventListener('pageshow', syncTimer);
    };
  }, [result, isTimerPaused, timerEnabled]);

  const timerUrgency = getTimerUrgency({
    enabled: timerEnabled,
    remainingSeconds,
    totalSeconds: totalTimerSeconds,
  });
  const timerRemainingRatio = timerEnabled
    ? getRemainingRatio(remainingSeconds, totalTimerSeconds)
    : 0;

  const handleToggleTimerPause = () => {
    if (isTimerPaused) {
      timerStateRef.current = resumeWallClockTimer(timerStateRef.current);
      setIsTimerPaused(false);
    } else {
      timerStateRef.current = pauseWallClockTimer(timerStateRef.current);
      const reading = readWallClockTimer(timerStateRef.current);
      setElapsedSeconds(reading.elapsedSeconds);
      if (timerEnabled) {
        setRemainingSeconds(reading.remainingSeconds);
      }
      setIsTimerPaused(true);
    }
  };

  const handleApplyTimerSeconds = (seconds: number, isCustom: boolean) => {
    timerStateRef.current = resetWallClockCountdown(timerStateRef.current, seconds, {
      running: !result,
      preserveElapsed: true,
    });
    setTimerEnabled(true);
    setTotalTimerSeconds(seconds);
    setRemainingSeconds(seconds);
    setIsTimerPaused(false);
    setIsCustomDuration(isCustom);
    setMobileCustomInput(String(Math.max(1, Math.round(seconds / 60))));
    setMobileCustomError(null);
  };

  const handleResetTimer = () => {
    timerStateRef.current = resetWallClockCountdown(timerStateRef.current, totalTimerSeconds, {
      running: !result,
      preserveElapsed: true,
    });
    setRemainingSeconds(totalTimerSeconds);
    setIsTimerPaused(false);
  };

  const handleDisableTimer = () => {
    if (!result) {
      timerStateRef.current = resumeWallClockTimer(timerStateRef.current);
    }
    setTimerEnabled(false);
    setIsTimerPaused(false);
    setIsCustomDuration(false);
  };

  const handleMobileCustomSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCustomMinutesToSeconds(mobileCustomInput);
    if (!parsed.valid || !parsed.seconds) {
      setMobileCustomError(parsed.error || 'Enter valid minutes.');
      return;
    }
    handleApplyTimerSeconds(parsed.seconds, parsed.minutes !== Math.max(1, quiz.questions.length));
    setMobileTimerOpen(false);
  };

  const handleRetakeClick = () => {
    timerStateRef.current = createWallClockTimer(totalTimerSeconds, { running: true });
    setRemainingSeconds(totalTimerSeconds);
    setElapsedSeconds(0);
    setIsTimerPaused(false);
    onRetakeQuiz();
  };

  // Per-question inline concern report composer state
  const [reportingQuestionId, setReportingQuestionId] = useState<string | null>(null);
  const [reportCategory, setReportCategory] = useState<QuestionIssueCategory>('wrong_answer');
  const [reportText, setReportText] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSuccessQuestionId, setReportSuccessQuestionId] = useState<string | null>(null);

  // Admin inline official remark editor state
  const [editingRemarkQuestionId, setEditingRemarkQuestionId] = useState<string | null>(null);
  const [adminRemarkType, setAdminRemarkType] = useState<QuestionRemarkType>('clarification');
  const [adminRemarkText, setAdminRemarkText] = useState('');
  const [adminRemarkActive, setAdminRemarkActive] = useState(true);
  const [adminRemarkBusy, setAdminRemarkBusy] = useState(false);
  const [adminRemarkError, setAdminRemarkError] = useState<string | null>(null);

  const scoreBannerRef = useRef<HTMLElement | null>(null);

  const detailByQuestionId = useMemo(() => {
    const map = new Map<string, QuizEvaluationResult['details'][number]>();
    if (result) {
      for (const d of result.details) {
        map.set(d.questionId, d);
      }
    }
    return map;
  }, [result]);

  const questionKeyById = useMemo(() => {
    const map = new Map<string, string>();
    for (const q of quiz.questions) {
      map.set(q.id, buildQuestionKeyForMcq(q, quiz.subjectId, quiz.publishedDate));
    }
    return map;
  }, [quiz.questions, quiz.subjectId, quiz.publishedDate]);

  const hasCarveOuts = useMemo(
    () => quiz.questions.some((q) => q.isCarveOutTested),
    [quiz.questions],
  );

  const verifiedRemarksCount = useMemo(
    () =>
      quiz.questions.filter((q) => {
        const key = questionKeyById.get(q.id);
        const remark = key ? remarksByQuestionKey[key] : undefined;
        return Boolean(remark && remark.isActive);
      }).length,
    [quiz.questions, questionKeyById, remarksByQuestionKey],
  );

  const visibleQuestions = useMemo(() => {
    if (!result || reviewFilter === 'all') return quiz.questions;
    return quiz.questions.filter((q) => {
      const detail = detailByQuestionId.get(q.id);
      if (reviewFilter === 'incorrect') {
        return detail && !detail.isCorrect && detail.selectedIndex !== null;
      }
      if (reviewFilter === 'unanswered') {
        return detail && detail.selectedIndex === null;
      }
      if (reviewFilter === 'carveouts') {
        return Boolean(q.isCarveOutTested);
      }
      if (reviewFilter === 'remarks') {
        const key = questionKeyById.get(q.id);
        const remark = key ? remarksByQuestionKey[key] : undefined;
        return Boolean(remark && remark.isActive);
      }
      return true;
    });
  }, [
    quiz.questions,
    result,
    reviewFilter,
    detailByQuestionId,
    questionKeyById,
    remarksByQuestionKey,
  ]);

  const blocks = useMemo(() => groupIntoRenderBlocks(visibleQuestions), [visibleQuestions]);

  const globalIndexById = useMemo(() => {
    const map = new Map<string, number>();
    quiz.questions.forEach((q, idx) => map.set(q.id, idx));
    return map;
  }, [quiz.questions]);

  const attemptedCount = Object.keys(answers).length;

  const allVisibleCollapsed = useMemo(() => {
    if (visibleQuestions.length === 0) return false;
    return visibleQuestions.every((q) => Boolean(collapsedQuestions[q.id]));
  }, [visibleQuestions, collapsedQuestions]);

  const scrollToQuestion = (questionId: string) => {
    // Auto-expand question if the student hops to a minimized question
    setCollapsedQuestions((prev) => (prev[questionId] ? { ...prev, [questionId]: false } : prev));
    setMobileNavOpen(false);
    // If filtered out during review, reset filter so the hopped question is visible
    if (result && reviewFilter !== 'all') {
      const isVisible = visibleQuestions.some((q) => q.id === questionId);
      if (!isVisible) setReviewFilter('all');
    }
    window.setTimeout(() => {
      const el = document.getElementById(`quiz-question-${questionId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  };

  const toggleScenario = (blockKey: string) => {
    setCollapsedScenarios((prev) => ({ ...prev, [blockKey]: !prev[blockKey] }));
  };

  const toggleQuestion = (questionId: string) => {
    setCollapsedQuestions((prev) => ({ ...prev, [questionId]: !prev[questionId] }));
  };

  const handleToggleAllQuestions = () => {
    if (allVisibleCollapsed) {
      setCollapsedQuestions({});
    } else {
      const next: Record<string, boolean> = {};
      for (const q of quiz.questions) {
        next[q.id] = true;
      }
      setCollapsedQuestions(next);
    }
  };

  const handleSubmitClick = () => {
    onSubmitQuiz();
    window.setTimeout(() => {
      scoreBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const openReportForm = (questionId: string) => {
    setEditingRemarkQuestionId(null);
    if (reportingQuestionId === questionId) {
      setReportingQuestionId(null);
      return;
    }
    setReportingQuestionId(questionId);
    setReportCategory('wrong_answer');
    setReportText('');
    setReportError(null);
    setReportSuccessQuestionId(null);
  };

  const handleReportSubmit = async (q: McqQuestion, globalIdx: number) => {
    const qKey = questionKeyById.get(q.id) || buildQuestionKeyForMcq(q, quiz.subjectId, quiz.publishedDate);
    const trimmed = reportText.trim();
    if (trimmed.length < QUESTION_REVIEW_LIMITS.concernTextMin) {
      setReportError(
        `Please describe your concern in at least ${QUESTION_REVIEW_LIMITS.concernTextMin} characters.`,
      );
      return;
    }
    setReportBusy(true);
    setReportError(null);
    try {
      await onSubmitQuestionReport({
        questionKey: qKey,
        quizDate: q.sourceQuizDate || quiz.publishedDate,
        questionNo: q.questionNo || `Q${globalIdx + 1}`,
        questionSnippet: buildQuestionSnippet(q.question),
        standardRef: q.standardRef || q.chapter || '',
        issueCategory: reportCategory,
        concernText: trimmed,
      });
      setReportingQuestionId(null);
      setReportText('');
      setReportSuccessQuestionId(q.id);
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : 'Could not submit your review right now.',
      );
    } finally {
      setReportBusy(false);
    }
  };

  const openAdminRemarkEditor = (q: McqQuestion) => {
    setReportingQuestionId(null);
    if (editingRemarkQuestionId === q.id) {
      setEditingRemarkQuestionId(null);
      return;
    }
    const qKey = questionKeyById.get(q.id) || buildQuestionKeyForMcq(q, quiz.subjectId, quiz.publishedDate);
    const existing = remarksByQuestionKey[qKey];
    setEditingRemarkQuestionId(q.id);
    setAdminRemarkType(existing?.remarkType || 'clarification');
    setAdminRemarkText(existing?.remarkText || '');
    setAdminRemarkActive(existing ? existing.isActive : true);
    setAdminRemarkError(null);
  };

  const handleSaveAdminRemarkClick = async (q: McqQuestion, globalIdx: number) => {
    const qKey = questionKeyById.get(q.id) || buildQuestionKeyForMcq(q, quiz.subjectId, quiz.publishedDate);
    const trimmed = adminRemarkText.trim();
    if (trimmed.length < QUESTION_REVIEW_LIMITS.remarkTextMin) {
      setAdminRemarkError(
        `Official remark must be at least ${QUESTION_REVIEW_LIMITS.remarkTextMin} characters.`,
      );
      return;
    }
    setAdminRemarkBusy(true);
    setAdminRemarkError(null);
    try {
      await onSaveAdminRemark({
        questionKey: qKey,
        quizDate: q.sourceQuizDate || quiz.publishedDate,
        questionNo: q.questionNo || `Q${globalIdx + 1}`,
        questionSnippet: buildQuestionSnippet(q.question),
        remarkType: adminRemarkType,
        remarkText: trimmed,
        isActive: adminRemarkActive,
      });
      setEditingRemarkQuestionId(null);
    } catch (err) {
      setAdminRemarkError(
        err instanceof Error ? err.message : 'Could not save official remark.',
      );
    } finally {
      setAdminRemarkBusy(false);
    }
  };

  const handleDeleteAdminRemarkClick = async (q: McqQuestion) => {
    const qKey = questionKeyById.get(q.id) || buildQuestionKeyForMcq(q, quiz.subjectId, quiz.publishedDate);
    setAdminRemarkBusy(true);
    setAdminRemarkError(null);
    try {
      await onDeleteAdminRemark(qKey);
      setEditingRemarkQuestionId(null);
    } catch (err) {
      setAdminRemarkError(
        err instanceof Error ? err.message : 'Could not remove official remark.',
      );
    } finally {
      setAdminRemarkBusy(false);
    }
  };

  const renderQuestionGridButtons = () =>
    quiz.questions.map((q, idx) => {
      const isAnswered = Object.prototype.hasOwnProperty.call(answers, q.id);
      const detail = detailByQuestionId.get(q.id);
      const qKey = questionKeyById.get(q.id);
      const hasRemark = Boolean(qKey && remarksByQuestionKey[qKey]?.isActive);
      const isMinimized = Boolean(collapsedQuestions[q.id]);
      const qLabel = q.questionNo || `Q${idx + 1}`;

      let btnClass = 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-400';
      let statusLabel = 'Unanswered';
      if (detail) {
        if (detail.isCorrect) {
          btnClass = 'bg-emerald-50 border-emerald-300 text-emerald-800 font-semibold';
          statusLabel = 'Correct';
        } else if (detail.selectedIndex !== null) {
          btnClass = 'bg-red-50 border-red-300 text-red-800 font-semibold';
          statusLabel = 'Incorrect';
        } else {
          btnClass = 'bg-slate-50 border-slate-200 text-slate-400';
          statusLabel = 'Unanswered';
        }
      } else if (isAnswered) {
        btnClass = 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8] font-semibold';
        statusLabel = 'Answered';
      }

      return (
        <button
          key={q.id}
          type="button"
          onClick={() => scrollToQuestion(q.id)}
          aria-label={`Jump to ${qLabel} (${statusLabel}${hasRemark ? ', verified remark available' : ''}${isMinimized ? ', minimized' : ''})`}
          title={`${qLabel} · ${statusLabel}${hasRemark ? ' · Verified Admin Remark' : ''}`}
          className={`relative h-8 px-1 rounded-lg border text-[11px] font-mono tabular-nums transition-colors cursor-pointer flex items-center justify-center ${btnClass}`}
        >
          <span>{qLabel}</span>
          {hasRemark && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white"
            />
          )}
        </button>
      );
    });

  return (
    <div className="space-y-5">
      {/* Mobile / Tablet Compact Pinned Navigator + Timer Bar (< lg) */}
      <div
        data-tour="quiz-runner-mobile-bar"
        className="lg:hidden sticky top-[112px] sm:top-[64px] z-20 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-xs overflow-hidden"
      >
        <div className="px-3.5 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setMobileTimerOpen(false);
                setMobileNavOpen((prev) => !prev);
              }}
              aria-expanded={mobileNavOpen}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 cursor-pointer shrink-0"
            >
              <ListChecks className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {attemptedCount}/{quiz.questions.length}
              </span>
              {mobileNavOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              )}
            </button>

            <span aria-hidden="true" className="h-4 w-px bg-slate-200 shrink-0" />

            {/* Compact Live Countdown Trigger */}
            <button
              type="button"
              onClick={() => {
                if (result) return;
                setMobileNavOpen(false);
                setMobileTimerOpen((prev) => !prev);
              }}
              aria-expanded={!result && mobileTimerOpen}
              aria-label="Quiz countdown timer settings"
              className={`inline-flex items-center gap-1.5 font-mono text-base font-bold tabular-nums tracking-tight ${
                result ? 'cursor-default text-slate-600' : 'cursor-pointer'
              } ${
                result
                  ? ''
                  : isTimerPaused
                    ? 'text-slate-400'
                    : timerUrgency === 'critical' || timerUrgency === 'expired'
                      ? 'text-red-700'
                      : timerUrgency === 'warning'
                        ? 'text-amber-700'
                        : 'text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" />
              <span>
                {result
                  ? elapsedSeconds > 0
                    ? formatElapsedDuration(elapsedSeconds)
                    : 'Saved'
                  : timerEnabled
                    ? formatTimerClock(remainingSeconds)
                    : 'Off'}
              </span>
              {!result && (
                <SlidersHorizontal className="w-3 h-3 text-slate-400" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleAllQuestions}
              aria-label={allVisibleCollapsed ? 'Expand all questions' : 'Minimize all questions'}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              {allVisibleCollapsed ? (
                <>
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Expand All</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-3 h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Minimize All</span>
                </>
              )}
            </button>

            {!result && (
              <button
                type="button"
                data-tour="quiz-runner-mobile-save"
                onClick={onSaveProgress}
                disabled={isSavingDraft || attemptedCount === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3 h-3" aria-hidden="true" />
                <span>{isSavingDraft ? 'Saving' : 'Save'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Slim Bottom Depleting Progress Edge on Mobile Pinned Bar */}
        {!result && timerEnabled && (
          <div className="h-0.5 w-full bg-slate-100">
            <div
              className={`h-full transition-[width,background-color] duration-1000 ease-linear ${
                isTimerPaused
                  ? 'bg-slate-400'
                  : timerUrgency === 'critical' || timerUrgency === 'expired'
                    ? 'bg-red-600'
                    : timerUrgency === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-[#2563EB]'
              }`}
              style={{ width: `${timerRemainingRatio * 100}%` }}
            />
          </div>
        )}

        {/* Mobile Expandable Custom Timer Controls */}
        {!result && mobileTimerOpen && (
          <div className="px-3.5 py-3 border-t border-slate-100 bg-slate-50/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    handleApplyTimerSeconds(defaultTimerSeconds, false);
                    setMobileTimerOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-mono text-slate-700 cursor-pointer"
                >
                  2m/Q ({Math.round(defaultTimerSeconds / 60)}m)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const mid = Math.min(
                      TIMER_LIMITS.maxCustomMinutes,
                      Math.max(1, Math.ceil(quiz.questions.length * 1.5)),
                    );
                    handleApplyTimerSeconds(mid * 60, true);
                    setMobileTimerOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-mono text-slate-700 cursor-pointer"
                >
                  1.5m/Q
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fast = Math.min(
                      TIMER_LIMITS.maxCustomMinutes,
                      Math.max(1, quiz.questions.length),
                    );
                    handleApplyTimerSeconds(fast * 60, true);
                    setMobileTimerOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-mono text-slate-700 cursor-pointer"
                >
                  1m/Q
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleDisableTimer();
                    setMobileTimerOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-600 cursor-pointer"
                >
                  Off
                </button>
              </div>

              {timerEnabled && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleToggleTimerPause}
                    aria-label={isTimerPaused ? 'Resume timer' : 'Pause timer'}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    {isTimerPaused ? (
                      <Play className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <Pause className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{isTimerPaused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetTimer}
                    aria-label="Reset timer"
                    className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            <form onSubmit={handleMobileCustomSubmit} className="flex items-center gap-2">
              <label htmlFor="mobile-custom-timer-mins" className="text-[11px] text-slate-600">
                Custom mins:
              </label>
              <input
                id="mobile-custom-timer-mins"
                type="number"
                min={TIMER_LIMITS.minCustomMinutes}
                max={TIMER_LIMITS.maxCustomMinutes}
                step={1}
                value={mobileCustomInput}
                onChange={(e) => {
                  setMobileCustomInput(e.target.value);
                  setMobileCustomError(null);
                }}
                className="w-20 h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-mono text-slate-900"
              />
              <button
                type="submit"
                className="px-3 h-8 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
              >
                Set
              </button>
            </form>
            {mobileCustomError && (
              <p role="alert" className="text-[11px] text-red-700">
                {mobileCustomError}
              </p>
            )}
          </div>
        )}

        {mobileNavOpen && (
          <div className="px-3.5 pb-3 pt-2 border-t border-slate-100 max-h-56 overflow-y-auto">
            <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
              {renderQuestionGridButtons()}
            </div>
          </div>
        )}
      </div>

      {/* Main Two-Column Desktop Workspace (Questions Left + Pinned Navigator Right) */}
      <div className="flex flex-col lg:flex-row lg:items-start gap-6">
        {/* Left Main Content Column */}
        <div className="min-w-0 flex-1 space-y-6">
          {/* Top Action & Quiz Header */}
          <div
            data-tour="quiz-runner-header"
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={onBackToBrowser}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to Calendar &amp; Quiz Builder</span>
              </button>

              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 tabular-nums">
                <span>{quiz.subjectName}</span>
                <span aria-hidden="true">·</span>
                <span>{formatIsoDateReadable(quiz.publishedDate)}</span>
                <span aria-hidden="true">·</span>
                <span>{quiz.questions.length} Questions</span>
                <span aria-hidden="true">·</span>
                <span>{quiz.totalMarks} Marks</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug">
                  {quiz.title}
                </h2>
                <p className="text-xs text-slate-500">
                  {quiz.sourceLabel}
                  {quiz.structureSummary && quiz.structureSummary.caseStudies > 0
                    ? ` · ${quiz.structureSummary.caseStudies} Case Studies (${quiz.structureSummary.caseStudyMcqs} MCQs) + ${quiz.structureSummary.standaloneMcqs} Standalone MCQs`
                    : ''}
                  {verifiedRemarksCount > 0
                    ? ` · ${verifiedRemarksCount} Verified Admin ${
                        verifiedRemarksCount === 1 ? 'Remark' : 'Remarks'
                      }`
                    : ''}
                </p>
              </div>

              {!result && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-tour="quiz-runner-save"
                    onClick={onSaveProgress}
                    disabled={isSavingDraft || attemptedCount === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isSavingDraft ? 'Saving...' : 'Save Progress'}</span>
                  </button>
                  <button
                    type="button"
                    data-tour="quiz-runner-submit"
                    onClick={handleSubmitClick}
                    disabled={isSubmitting || attemptedCount === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <span>{isSubmitting ? 'Submitting...' : 'Submit & Check Results'}</span>
                  </button>
                </div>
              )}
            </div>

            {saveStatusMessage && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">
                <CloudCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{saveStatusMessage}</span>
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2"
              >
                {actionError}
              </div>
            )}
          </div>

          {/* Evaluation Score Banner (Completed View) */}
          {result && (
            <section
              ref={scoreBannerRef}
              aria-label="Quiz score summary"
              className="bg-white border border-blue-200 rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-24"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-mono font-semibold text-[#2563EB]">
                    Saved Result · Evaluation Complete
                  </p>
                  <h3 className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                    {result.earnedMarks} / {result.totalMarks} Marks ({result.percentage}%)
                  </h3>
                  <p className="text-sm text-slate-600 tabular-nums">
                    {result.correctCount} correct ·{' '}
                    {result.attemptedCount - result.correctCount} incorrect ·{' '}
                    {result.totalQuestions - result.attemptedCount} unanswered out of{' '}
                    {result.totalQuestions} questions
                    {elapsedSeconds > 0
                      ? ` · Time taken: ${formatElapsedDuration(elapsedSeconds)}`
                      : ''}
                    .
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleRetakeClick}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retake Quiz</span>
                </button>
              </div>

              {/* Review Filter Tabs */}
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${result.totalQuestions})` },
                    {
                      id: 'incorrect',
                      label: `Incorrect (${result.attemptedCount - result.correctCount})`,
                    },
                    {
                      id: 'unanswered',
                      label: `Unanswered (${result.totalQuestions - result.attemptedCount})`,
                    },
                    ...(hasCarveOuts ? [{ id: 'carveouts' as const, label: 'Carve-Outs' }] : []),
                    ...(verifiedRemarksCount > 0
                      ? [
                          {
                            id: 'remarks' as const,
                            label: `Admin Remarks (${verifiedRemarksCount})`,
                          },
                        ]
                      : []),
                  ] as Array<{ id: ReviewFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReviewFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      reviewFilter === tab.id
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Case Studies & Standalone Question Blocks */}
          {blocks.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
              No questions match the selected review filter.
            </div>
          ) : (
            <div className="space-y-6">
              {blocks.map((block) => {
                const isScenarioCollapsed = Boolean(collapsedScenarios[block.key]);
                return (
                  <section key={block.key} className="space-y-3">
                    {/* Case Study Scenario Container */}
                    {block.kind === 'case_study' && block.caseScenario && (
                      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                              <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB]">
                                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                                Integrated Case Study
                              </span>
                              {block.caseTopics && block.caseTopics.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{block.caseTopics.join(' / ')}</span>
                                </>
                              )}
                              {block.sourceQuizDate && quiz.mode !== 'date' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>From {formatIsoDateReadable(block.sourceQuizDate)}</span>
                                </>
                              )}
                            </div>
                            <h3 className="text-base font-bold text-slate-900 leading-snug">
                              {block.caseStudyTitle}
                            </h3>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleScenario(block.key)}
                            aria-expanded={!isScenarioCollapsed}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>{isScenarioCollapsed ? 'Show Case' : 'Hide Case'}</span>
                            {isScenarioCollapsed ? (
                              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>

                        {!isScenarioCollapsed && (
                          <div className="p-5 sm:p-6 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap break-words bg-white">
                            {block.caseScenario}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Questions inside this block */}
                    <div className="space-y-3">
                      {block.items.map(({ question: q }) => {
                        const globalIdx = globalIndexById.get(q.id) ?? 0;
                        const qLabel = q.questionNo || `Q${globalIdx + 1}`;
                        const qKey =
                          questionKeyById.get(q.id) ||
                          buildQuestionKeyForMcq(q, quiz.subjectId, quiz.publishedDate);
                        const selectedIdx = answers[q.id];
                        const hasSelected = typeof selectedIdx === 'number';
                        const selectedLetter = hasSelected
                          ? q.optionLabels?.[selectedIdx] || String.fromCharCode(65 + selectedIdx)
                          : null;
                        const detail = detailByQuestionId.get(q.id);
                        const isQuestionCollapsed = Boolean(collapsedQuestions[q.id]);

                        const officialRemark = remarksByQuestionKey[qKey];
                        const showOfficialRemark = Boolean(
                          officialRemark && (officialRemark.isActive || isAdmin),
                        );
                        const myReports = userReportsByQuestionKey[qKey] || [];
                        const isReporting = reportingQuestionId === q.id;
                        const isEditingRemark = editingRemarkQuestionId === q.id;

                        return (
                          <article
                            key={q.id}
                            id={`quiz-question-${q.id}`}
                            data-tour={globalIdx === 0 ? 'quiz-runner-question' : undefined}
                            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-28 sm:scroll-mt-24"
                          >
                            {/* Question Header Row with Minimize / Expand Toggle */}
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs font-mono text-slate-500 tabular-nums min-w-0">
                                <span className="font-semibold text-slate-900">{qLabel}</span>
                                <span aria-hidden="true">·</span>
                                <span>{q.standardRef || q.chapter}</span>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#2563EB] font-semibold">
                                  {q.marks} Marks
                                </span>
                                {q.isCarveOutTested && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-slate-700">Ind AS Carve-Out</span>
                                  </>
                                )}
                                {q.sourceQuizDate && quiz.mode !== 'date' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatIsoDateReadable(q.sourceQuizDate)}</span>
                                  </>
                                )}
                              </div>

                              <button
                                type="button"
                                data-tour={globalIdx === 0 ? 'quiz-runner-collapse' : undefined}
                                onClick={() => toggleQuestion(q.id)}
                                aria-expanded={!isQuestionCollapsed}
                                aria-label={
                                  isQuestionCollapsed
                                    ? `Expand ${qLabel}`
                                    : `Minimize ${qLabel}`
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <span>
                                  {isQuestionCollapsed ? 'Show Question' : 'Minimize'}
                                </span>
                                {isQuestionCollapsed ? (
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>

                            {isQuestionCollapsed ? (
                              /* Compact Minimized Preview Row */
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs">
                                <p className="text-slate-600 truncate min-w-0">
                                  {q.question}
                                </p>
                                <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                                  {officialRemark?.isActive && (
                                    <span className="text-amber-700 font-semibold">
                                      Admin Remark
                                    </span>
                                  )}
                                  {detail ? (
                                    <span
                                      className={
                                        detail.isCorrect
                                          ? 'text-emerald-700 font-semibold'
                                          : 'text-red-700 font-semibold'
                                      }
                                    >
                                      {detail.isCorrect
                                        ? `Correct (+${detail.earnedMarks})`
                                        : detail.selectedIndex === null
                                          ? 'Unanswered'
                                          : 'Incorrect'}
                                    </span>
                                  ) : selectedLetter ? (
                                    <span className="text-[#1D4ED8] font-semibold">
                                      Option {selectedLetter} selected
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">Unanswered</span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <>
                                {/* Full Question Stem */}
                                <p className="text-[15px] font-semibold leading-relaxed text-slate-900">
                                  {q.question}
                                </p>

                                {/* Verified Official Admin Remark / Errata Callout */}
                                {showOfficialRemark && officialRemark && (
                                  <div
                                    role="note"
                                    aria-label={`Verified remark for ${qLabel}`}
                                    className={`rounded-xl border p-3.5 space-y-1.5 ${
                                      officialRemark.isActive
                                        ? 'bg-amber-50/70 border-amber-200'
                                        : 'bg-slate-50 border-slate-200 opacity-80'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <p className="font-semibold text-amber-950 flex items-center gap-1.5">
                                        <ShieldCheck
                                          className="w-4 h-4 text-amber-700 shrink-0"
                                          aria-hidden="true"
                                        />
                                        <span>
                                          {QUESTION_REMARK_TYPE_LABELS[officialRemark.remarkType]}
                                          {!officialRemark.isActive ? ' (Hidden from students)' : ''}
                                        </span>
                                      </p>
                                      <span className="text-[11px] font-mono text-amber-800/90">
                                        {officialRemark.creditedUserName
                                          ? officialRemark.sourceMode === 'user_verified'
                                            ? `Flagged by ${officialRemark.creditedUserName} · Verified by Admin`
                                            : `Flagged by ${officialRemark.creditedUserName} · Refined by Admin`
                                          : 'Official Admin Note'}
                                      </span>
                                    </div>
                                    <p className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                                      {officialRemark.remarkText}
                                    </p>
                                  </div>
                                )}

                                {/* MCQ Options */}
                                <div
                                  className="space-y-2"
                                  role="radiogroup"
                                  aria-label={`Options for ${qLabel}`}
                                >
                                  {q.options.map((opt, optIdx) => {
                                    const optLetter =
                                      q.optionLabels?.[optIdx] || String.fromCharCode(65 + optIdx);
                                    const isChosen = selectedIdx === optIdx;
                                    const isCorrectOption = optIdx === q.correctOptionIndex;

                                    let stateStyle =
                                      'bg-slate-50 border-slate-200 text-slate-800 hover:border-blue-300 hover:bg-[#EFF6FF]/40';

                                    if (result) {
                                      if (isCorrectOption) {
                                        stateStyle =
                                          'bg-emerald-50 border-emerald-500 text-emerald-950 font-medium';
                                      } else if (isChosen && !isCorrectOption) {
                                        stateStyle = 'bg-red-50 border-red-400 text-red-900';
                                      } else {
                                        stateStyle = 'bg-white border-slate-200 text-slate-400';
                                      }
                                    } else if (isChosen) {
                                      stateStyle =
                                        'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8] font-medium';
                                    }

                                    return (
                                      <button
                                        key={`${q.id}-${optLetter}`}
                                        type="button"
                                        role="radio"
                                        aria-checked={isChosen}
                                        disabled={Boolean(result)}
                                        onClick={() => onChooseOption(q.id, optIdx)}
                                        className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors flex items-start justify-between gap-3 ${
                                          result ? '' : 'cursor-pointer'
                                        } ${stateStyle}`}
                                      >
                                        <span className="leading-relaxed">
                                          <span className="font-mono font-semibold mr-2.5 text-xs">
                                            {optLetter}.
                                          </span>
                                          {opt}
                                        </span>
                                        {result && isCorrectOption && (
                                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0 mt-0.5">
                                            <CheckCircle2
                                              className="w-4 h-4"
                                              aria-hidden="true"
                                            />
                                            Correct
                                          </span>
                                        )}
                                        {result && isChosen && !isCorrectOption && (
                                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 shrink-0 mt-0.5">
                                            <XCircle className="w-4 h-4" aria-hidden="true" />
                                            Your Pick
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>

                                {/* Explanation after evaluation */}
                                {detail && (
                                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                                    <p className="text-xs font-semibold text-slate-900 font-mono tabular-nums">
                                      {detail.isCorrect
                                        ? `Correct (+${detail.earnedMarks} / ${detail.maxMarks} marks)`
                                        : `${detail.selectedIndex === null ? 'Unanswered' : 'Incorrect'} (0 / ${detail.maxMarks} marks) — Correct Answer: Option ${
                                            q.optionLabels?.[detail.correctIndex] ||
                                            String.fromCharCode(65 + detail.correctIndex)
                                          }`}
                                    </p>
                                    <p className="text-sm leading-relaxed text-slate-700">
                                      {detail.explanation}
                                    </p>
                                  </div>
                                )}

                                {/* Footer: Report Concern / Student's Own Report Status / Admin Remark Editor */}
                                <div className="pt-3 border-t border-slate-100 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <div className="flex flex-wrap items-center gap-3">
                                      <button
                                        type="button"
                                        data-tour={globalIdx === 0 ? 'quiz-runner-review' : undefined}
                                        onClick={() => openReportForm(q.id)}
                                        aria-expanded={isReporting}
                                        className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-900 font-medium transition-colors cursor-pointer"
                                      >
                                        <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>
                                          {isReporting
                                            ? 'Close concern form'
                                            : 'Report concern / suggest correction'}
                                        </span>
                                      </button>

                                      {isAdmin && (
                                        <button
                                          type="button"
                                          onClick={() => openAdminRemarkEditor(q)}
                                          aria-expanded={isEditingRemark}
                                          className="inline-flex items-center gap-1.5 text-[#2563EB] hover:text-[#1D4ED8] font-semibold transition-colors cursor-pointer"
                                        >
                                          <PenSquare className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>
                                            {isEditingRemark
                                              ? 'Close admin editor'
                                              : officialRemark
                                                ? 'Edit Official Remark'
                                                : 'Add Official Remark'}
                                          </span>
                                        </button>
                                      )}
                                    </div>

                                    {reportSuccessQuestionId === q.id && (
                                      <span className="text-emerald-700 font-medium">
                                        Submitted for admin verification.
                                      </span>
                                    )}
                                  </div>

                                  {/* Show this student's own submitted concerns on this question */}
                                  {myReports.length > 0 && (
                                    <div className="space-y-1.5">
                                      {myReports.map((rep) => (
                                        <div
                                          key={rep.id}
                                          className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                                        >
                                          <div className="space-y-0.5 min-w-0">
                                            <p className="font-mono text-[11px] text-slate-600">
                                              Your review ·{' '}
                                              <span
                                                className={
                                                  rep.status === 'accepted'
                                                    ? 'text-emerald-700 font-semibold'
                                                    : rep.status === 'dismissed'
                                                      ? 'text-slate-500 font-semibold'
                                                      : 'text-amber-700 font-semibold'
                                                }
                                              >
                                                {rep.status === 'accepted'
                                                  ? 'Accepted by Admin'
                                                  : rep.status === 'dismissed'
                                                    ? 'Reviewed & Dismissed'
                                                    : 'Pending Admin Review'}
                                              </span>
                                            </p>
                                            <p className="text-slate-700 break-words">
                                              {rep.concernText}
                                            </p>
                                            {rep.adminResolutionNote && (
                                              <p className="text-slate-500 italic">
                                                Admin note: {rep.adminResolutionNote}
                                              </p>
                                            )}
                                          </div>
                                          {rep.status === 'pending' && (
                                            <button
                                              type="button"
                                              onClick={() => void onWithdrawQuestionReport(rep.id)}
                                              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-red-700 shrink-0 cursor-pointer"
                                            >
                                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                                              <span>Withdraw</span>
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {/* Inline Student Concern Submission Form */}
                                  {isReporting && (
                                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                                      <div className="flex items-start gap-2 text-xs text-slate-600">
                                        <AlertTriangle
                                          className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                                          aria-hidden="true"
                                        />
                                        <p>
                                          Spotted an AI mistake, outdated Ind AS/SA treatment, or
                                          answer key issue on{' '}
                                          <strong className="text-slate-900">{qLabel}</strong>?
                                          Submit your review for the admin to verify and publish a
                                          note for all students.
                                        </p>
                                      </div>

                                      <div className="space-y-1">
                                        <label
                                          htmlFor={`report-cat-${q.id}`}
                                          className="block text-xs font-semibold text-slate-700"
                                        >
                                          Issue Type
                                        </label>
                                        <select
                                          id={`report-cat-${q.id}`}
                                          value={reportCategory}
                                          onChange={(e) =>
                                            setReportCategory(
                                              e.target.value as QuestionIssueCategory,
                                            )
                                          }
                                          className="w-full sm:w-80 h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                                        >
                                          {Object.entries(QUESTION_ISSUE_CATEGORY_LABELS).map(
                                            ([val, label]) => (
                                              <option key={val} value={val}>
                                                {label}
                                              </option>
                                            ),
                                          )}
                                        </select>
                                      </div>

                                      <div className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                          <label
                                            htmlFor={`report-text-${q.id}`}
                                            className="font-semibold text-slate-700"
                                          >
                                            Explain your concern or ICAI reference
                                          </label>
                                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                            {reportText.trim().length} /{' '}
                                            {QUESTION_REVIEW_LIMITS.concernTextMax}
                                          </span>
                                        </div>
                                        <textarea
                                          id={`report-text-${q.id}`}
                                          rows={3}
                                          maxLength={QUESTION_REVIEW_LIMITS.concernTextMax}
                                          value={reportText}
                                          onChange={(e) => setReportText(e.target.value)}
                                          placeholder="Example: Option B should be correct because under Ind AS 115 para 56, variable consideration is constrained..."
                                          className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                                        />
                                      </div>

                                      {reportError && (
                                        <p role="alert" className="text-xs text-red-700">
                                          {reportError}
                                        </p>
                                      )}

                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          disabled={reportBusy}
                                          onClick={() => void handleReportSubmit(q, globalIdx)}
                                          className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                                        >
                                          {reportBusy
                                            ? 'Submitting...'
                                            : 'Submit for Admin Review'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={reportBusy}
                                          onClick={() => setReportingQuestionId(null)}
                                          className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {/* Inline Admin Direct Official Remark Editor */}
                                  {isAdmin && isEditingRemark && (
                                    <div className="rounded-xl bg-amber-50/50 border border-amber-200 p-4 space-y-3">
                                      <p className="text-xs font-semibold text-slate-900">
                                        Admin Official Remark for {qLabel} (shown across Date,
                                        Chapter &amp; Random quizzes)
                                      </p>

                                      <div className="flex flex-wrap items-center gap-3">
                                        <div className="space-y-1">
                                          <label
                                            htmlFor={`admin-remark-type-${q.id}`}
                                            className="block text-[11px] font-semibold text-slate-700"
                                          >
                                            Remark Type
                                          </label>
                                          <select
                                            id={`admin-remark-type-${q.id}`}
                                            value={adminRemarkType}
                                            onChange={(e) =>
                                              setAdminRemarkType(
                                                e.target.value as QuestionRemarkType,
                                              )
                                            }
                                            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                                          >
                                            {Object.entries(QUESTION_REMARK_TYPE_LABELS).map(
                                              ([val, label]) => (
                                                <option key={val} value={val}>
                                                  {label}
                                                </option>
                                              ),
                                            )}
                                          </select>
                                        </div>

                                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pt-4 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={adminRemarkActive}
                                            onChange={(e) =>
                                              setAdminRemarkActive(e.target.checked)
                                            }
                                            className="rounded border-slate-300 text-[#2563EB]"
                                          />
                                          <span>Visible to all students</span>
                                        </label>
                                      </div>

                                      <textarea
                                        rows={3}
                                        maxLength={QUESTION_REVIEW_LIMITS.remarkTextMax}
                                        value={adminRemarkText}
                                        onChange={(e) => setAdminRemarkText(e.target.value)}
                                        placeholder="Write the official clarification, exception, or corrected answer key note to display on this question..."
                                        className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB]"
                                      />

                                      {adminRemarkError && (
                                        <p role="alert" className="text-xs text-red-700">
                                          {adminRemarkError}
                                        </p>
                                      )}

                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            disabled={adminRemarkBusy}
                                            onClick={() =>
                                              void handleSaveAdminRemarkClick(q, globalIdx)
                                            }
                                            className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                          >
                                            {adminRemarkBusy ? 'Saving...' : 'Save Official Remark'}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={adminRemarkBusy}
                                            onClick={() => setEditingRemarkQuestionId(null)}
                                            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer"
                                          >
                                            Cancel
                                          </button>
                                        </div>

                                        {officialRemark && (
                                          <button
                                            type="button"
                                            disabled={adminRemarkBusy}
                                            onClick={() => void handleDeleteAdminRemarkClick(q)}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            <span>Remove Remark</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* Bottom Submission Bar */}
          {!result && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-slate-600 font-mono tabular-nums">
                Answered <strong className="text-slate-900">{attemptedCount}</strong> of{' '}
                <strong className="text-slate-900">{quiz.questions.length}</strong> questions
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onSaveProgress}
                  disabled={isSavingDraft || attemptedCount === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>{isSavingDraft ? 'Saving...' : 'Save Progress'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSubmitClick}
                  disabled={isSubmitting || attemptedCount === 0}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] rounded-xl hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Quiz & View Reasoning'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Pinned Timer & Question Navigator Sidebar (lg+) */}
        <aside
          aria-label="Pinned timer and question navigator"
          data-tour="quiz-runner-navigator"
          className="hidden lg:flex lg:flex-col w-72 shrink-0 sticky top-[76px] max-h-[calc(100vh-96px)] bg-white border border-slate-200 rounded-2xl overflow-hidden"
        >
          {/* Pinned Countdown Timer (Default 1 min/Q + Custom Duration) */}
          <QuizTimerWidget
            questionCount={quiz.questions.length}
            timerEnabled={timerEnabled}
            totalSeconds={totalTimerSeconds}
            remainingSeconds={remainingSeconds}
            elapsedSeconds={elapsedSeconds}
            isPaused={isTimerPaused}
            isCompleted={Boolean(result)}
            isCustomDuration={isCustomDuration}
            onTogglePause={handleToggleTimerPause}
            onResetTimer={handleResetTimer}
            onApplyPresetSeconds={handleApplyTimerSeconds}
            onDisableTimer={handleDisableTimer}
          />

          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">Question Navigator</p>
              <p className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                {attemptedCount} / {quiz.questions.length} answered
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleAllQuestions}
              title={allVisibleCollapsed ? 'Expand all questions' : 'Minimize all questions'}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {allVisibleCollapsed ? (
                <>
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  <span>Expand All</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-3 h-3" aria-hidden="true" />
                  <span>Minimize All</span>
                </>
              )}
            </button>
          </div>

          {/* Scrollable Question Jump Grid */}
          <div className="p-3.5 overflow-y-auto flex-1 space-y-3">
            <div className="grid grid-cols-5 gap-1.5">{renderQuestionGridButtons()}</div>

            {/* Compact Non-Hue-Only Legend */}
            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
              {result ? (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-100 border border-emerald-400" />
                    Correct
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-red-100 border border-red-400" />
                    Incorrect
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#EFF6FF] border border-[#2563EB]" />
                    Answered
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-slate-50 border border-slate-300" />
                    Pending
                  </span>
                </>
              )}
              {verifiedRemarksCount > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Admin Remark
                </span>
              )}
            </div>
          </div>

          {/* Pinned Sidebar Footer Actions */}
          <div className="p-3.5 border-t border-slate-100 bg-slate-50/70 space-y-2">
            {!result ? (
              <>
                <button
                  type="button"
                  onClick={handleSubmitClick}
                  disabled={isSubmitting || attemptedCount === 0}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit & Check Results'}
                </button>
                <button
                  type="button"
                  onClick={onSaveProgress}
                  disabled={isSavingDraft || attemptedCount === 0}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isSavingDraft ? 'Saving...' : 'Save Progress Draft'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleRetakeClick}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retake Quiz</span>
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
