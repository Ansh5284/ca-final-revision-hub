import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileJson,
  History,
  Layers,
  LogIn,
  LogOut,
  Play,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { SUBJECTS, SUBJECT_MAP } from '../config/driveConfig';
import { GEMINI_QUIZ_JSON_TEMPLATE } from '../data/seedQuizzes';
import { isAdminUser } from '../firebase';
import {
  deleteQuizAttempt,
  fetchUserQuizAttempts,
  saveQuizProgressDraft,
  submitQuizAttempt,
} from '../services/quizAttemptService';
import {
  acceptReportAndPublishRemarkAsAdmin,
  deleteQuestionRemarkAsAdmin,
  fetchAllQuestionReportsForAdmin,
  fetchPublishedQuestionRemarks,
  fetchUserQuestionReports,
  resolveReportStatusAsAdmin,
  submitQuestionReport,
  upsertQuestionRemarkAsAdmin,
  withdrawQuestionReport,
} from '../services/quizReviewService';
import type {
  McqQuiz,
  QuestionRemarkType,
  QuestionReportStatus,
  QuizAttemptRecord,
  QuizEvaluationResult,
  QuizQuestionRemarkRecord,
  QuizQuestionReportRecord,
  SubjectId,
} from '../types/archive';
import { formatIsoDateReadable, getInitialCalendarMonth } from '../utils/quizCalendar';
import {
  buildChapterQuiz,
  buildRandomQuiz,
  evaluateMcqQuiz,
  extractQuizTopics,
} from '../utils/quizEngine';
import {
  buildQuizQuestionStatusMap,
  countQuizQuestionsByStatus,
  DEFAULT_QUIZ_STATUS_FILTERS,
  filterQuizQuestionsByStatus,
  getQuizQuestionStatusInfo,
  resolveQuizForSavedAttempt,
  type QuizStatusFilterSet,
} from '../utils/quizQuestionStatus';
import { sanitizeDisplayName } from '../utils/doubtValidation';
import { sortQuestionReportsForAdmin } from '../utils/quizReviewValidation';
import {
  QuizAdminReviewPanel,
  type AcceptAndPublishPayload,
} from './QuizAdminReviewPanel';
import { QuizCalendarWidget } from './QuizCalendarWidget';
import {
  QuizRunnerPanel,
  type AdminDirectRemarkPayload,
  type QuestionReportSubmitPayload,
} from './QuizRunnerPanel';

interface PopQuizViewProps {
  quizzes: McqQuiz[];
  defaultSubjectId: SubjectId;
  communityUser: User | null;
  authReady: boolean;
  onSignInCommunity: () => Promise<void>;
  onSignOutCommunity: () => Promise<void>;
  onQuizRunnerActiveChange?: (active: boolean) => void;
}

type BuilderTab = 'calendar' | 'chapter' | 'random' | 'admin_reviews';

export function PopQuizView({
  quizzes,
  defaultSubjectId,
  communityUser,
  authReady,
  onSignInCommunity,
  onSignOutCommunity,
  onQuizRunnerActiveChange,
}: PopQuizViewProps) {
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(defaultSubjectId);
  const [builderTab, setBuilderTab] = useState<BuilderTab>('calendar');

  // Auth & Firestore attempt history
  const [authBusy, setAuthBusy] = useState(false);
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Calendar state
  const subjectQuizzes = useMemo(
    () =>
      quizzes
        .filter((q) => q.subjectId === selectedSubjectId)
        .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)),
    [quizzes, selectedSubjectId],
  );

  const subjectAttempts = useMemo(
    () => attempts.filter((a) => a.subjectId === selectedSubjectId),
    [attempts, selectedSubjectId],
  );

  const initialMonth = useMemo(() => getInitialCalendarMonth(subjectQuizzes), [subjectQuizzes]);
  const [calMonth, setCalMonth] = useState(initialMonth);
  const [selectedDate, setSelectedDate] = useState<string>(
    subjectQuizzes[0]?.publishedDate || new Date().toISOString().slice(0, 10),
  );

  // Chapter / Standard builder state
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [carveOutsOnly, setCarveOutsOnly] = useState(false);
  const [chapterLimit, setChapterLimit] = useState<number>(0); // 0 = all matching
  const [chapterStatusFilters, setChapterStatusFilters] = useState<QuizStatusFilterSet>(() => ({
    ...DEFAULT_QUIZ_STATUS_FILTERS,
  }));

  // Random quiz builder state
  const [randomCount, setRandomCount] = useState<number>(15);
  const [randomStatusFilters, setRandomStatusFilters] = useState<QuizStatusFilterSet>(() => ({
    ...DEFAULT_QUIZ_STATUS_FILTERS,
  }));

  // Active quiz runner state
  const [activeQuiz, setActiveQuiz] = useState<McqQuiz | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);

  useEffect(() => {
    onQuizRunnerActiveChange?.(Boolean(activeQuiz));
    return () => onQuizRunnerActiveChange?.(false);
  }, [activeQuiz, onQuizRunnerActiveChange]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizEvaluationResult | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveStatusMessage, setSaveStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Question Reviews & Verified Official Remarks state
  const [remarksByQuestionKey, setRemarksByQuestionKey] = useState<
    Record<string, QuizQuestionRemarkRecord>
  >({});
  const [userReports, setUserReports] = useState<QuizQuestionReportRecord[]>([]);
  const [adminReports, setAdminReports] = useState<QuizQuestionReportRecord[]>([]);
  const [loadingAdminQueue, setLoadingAdminQueue] = useState(false);

  // JSON schema disclosure
  const [showSchema, setShowSchema] = useState(false);
  const [copiedSchema, setCopiedSchema] = useState(false);

  const isAdmin = useMemo(() => isAdminUser(communityUser), [communityUser]);
  const activeSubject = SUBJECT_MAP[selectedSubjectId] || SUBJECT_MAP.fr;
  const publicUserName = useMemo(
    () => (communityUser ? sanitizeDisplayName(communityUser.displayName, communityUser.email) : ''),
    [communityUser],
  );

  // Sync calendar anchor date whenever the user switches subjects or new Drive quizzes arrive
  useEffect(() => {
    const nextMonth = getInitialCalendarMonth(subjectQuizzes);
    setCalMonth(nextMonth);
    setSelectedDate(subjectQuizzes[0]?.publishedDate || new Date().toISOString().slice(0, 10));
    setSelectedTopics([]);
    setCarveOutsOnly(false);
  }, [selectedSubjectId, subjectQuizzes]);

  // Fetch user's saved quiz attempts + published remarks + own reports once auth is ready (bounded one-time reads)
  useEffect(() => {
    if (!authReady) return;
    if (!communityUser) {
      setAttempts([]);
      setUserReports([]);
      setAdminReports([]);
      setLoadingAttempts(false);
      setAttemptsError(null);
      if (builderTab === 'admin_reviews') {
        setBuilderTab('calendar');
      }
      return;
    }

    let cancelled = false;
    setLoadingAttempts(true);
    setAttemptsError(null);

    fetchUserQuizAttempts(communityUser)
      .then((records) => {
        if (!cancelled) {
          setAttempts(records);
          setLoadingAttempts(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAttemptsError(
            'Could not load your saved quiz history right now. Please check your connection.',
          );
          setLoadingAttempts(false);
        }
      });

    fetchPublishedQuestionRemarks()
      .then((map) => {
        if (!cancelled) setRemarksByQuestionKey(map);
      })
      .catch(() => {
        // Non-blocking: quiz still runs cleanly even if remarks fetch fails transiently
      });

    fetchUserQuestionReports(communityUser)
      .then((list) => {
        if (!cancelled) setUserReports(list);
      })
      .catch(() => {
        // Non-blocking
      });

    if (isAdminUser(communityUser)) {
      setLoadingAdminQueue(true);
      fetchAllQuestionReportsForAdmin()
        .then((allList) => {
          if (!cancelled) {
            setAdminReports(allList);
            setLoadingAdminQueue(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoadingAdminQueue(false);
        });
    } else {
      setAdminReports([]);
    }

    return () => {
      cancelled = true;
    };
  }, [authReady, communityUser]);

  const userReportsByQuestionKey = useMemo(() => {
    const map: Record<string, QuizQuestionReportRecord[]> = {};
    for (const rep of userReports) {
      if (!map[rep.questionKey]) map[rep.questionKey] = [];
      map[rep.questionKey].push(rep);
    }
    return map;
  }, [userReports]);

  const pendingAdminReportsCount = useMemo(
    () => adminReports.filter((r) => r.status === 'pending').length,
    [adminReports],
  );

  const topicInfo = useMemo(() => extractQuizTopics(subjectQuizzes), [subjectQuizzes]);

  const questionStatusMap = useMemo(
    () => buildQuizQuestionStatusMap(subjectAttempts, selectedSubjectId),
    [subjectAttempts, selectedSubjectId],
  );

  const allSubjectQuestionsForStatus = useMemo(
    () =>
      subjectQuizzes.flatMap((quiz) =>
        quiz.questions.map((q) => ({
          ...q,
          sourceQuizDate: q.sourceQuizDate || quiz.publishedDate,
        })),
      ),
    [subjectQuizzes],
  );

  const subjectStatusCounts = useMemo(
    () => countQuizQuestionsByStatus(allSubjectQuestionsForStatus, questionStatusMap),
    [allSubjectQuestionsForStatus, questionStatusMap],
  );

  const filteredRandomPoolCount = useMemo(
    () =>
      filterQuizQuestionsByStatus(
        allSubjectQuestionsForStatus,
        questionStatusMap,
        randomStatusFilters,
      ).length,
    [allSubjectQuestionsForStatus, questionStatusMap, randomStatusFilters],
  );

  const topicStatusCountsMap = useMemo(() => {
    const out: Record<
      string,
      { total: number; unanswered: number; saved_draft: number; submitted: number }
    > = {};
    for (const item of topicInfo.topics) {
      const built = buildChapterQuiz(subjectQuizzes, {
        subjectId: selectedSubjectId,
        subjectName: activeSubject.name,
        selectedTopics: [item.topic],
      });
      out[item.topic] = countQuizQuestionsByStatus(built ? built.questions : [], questionStatusMap);
    }
    return out;
  }, [topicInfo.topics, subjectQuizzes, selectedSubjectId, activeSubject.name, questionStatusMap]);

  const selectedTopicsPoolQuestions = useMemo(() => {
    if (selectedTopics.length === 0 && !carveOutsOnly) return [];
    const preview = buildChapterQuiz(subjectQuizzes, {
      subjectId: selectedSubjectId,
      subjectName: activeSubject.name,
      selectedTopics,
      carveOutsOnly,
    });
    return preview ? preview.questions : [];
  }, [subjectQuizzes, selectedSubjectId, activeSubject.name, selectedTopics, carveOutsOnly]);

  const selectedTopicsStatusCounts = useMemo(
    () => countQuizQuestionsByStatus(selectedTopicsPoolQuestions, questionStatusMap),
    [selectedTopicsPoolQuestions, questionStatusMap],
  );

  const matchingChapterQuestionCount = useMemo(
    () =>
      filterQuizQuestionsByStatus(
        selectedTopicsPoolQuestions,
        questionStatusMap,
        chapterStatusFilters,
      ).length,
    [selectedTopicsPoolQuestions, questionStatusMap, chapterStatusFilters],
  );

  const inProgressChapterDrafts = useMemo(
    () => subjectAttempts.filter((a) => a.mode === 'chapter' && a.status === 'in_progress'),
    [subjectAttempts],
  );

  const selectedDateQuizzes = useMemo(
    () => subjectQuizzes.filter((q) => q.publishedDate === selectedDate),
    [subjectQuizzes, selectedDate],
  );

  const selectedDateAttempts = useMemo(
    () =>
      subjectAttempts
        .filter((a) => a.quizDate === selectedDate)
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    [subjectAttempts, selectedDate],
  );

  const quizCountBySubject = useMemo(() => {
    const counts: Record<SubjectId, { quizCount: number; questionCount: number }> = {
      fr: { quizCount: 0, questionCount: 0 },
      afm: { quizCount: 0, questionCount: 0 },
      audit: { quizCount: 0, questionCount: 0 },
      dt: { quizCount: 0, questionCount: 0 },
      idt: { quizCount: 0, questionCount: 0 },
    };
    for (const q of quizzes) {
      counts[q.subjectId].quizCount += 1;
      counts[q.subjectId].questionCount += q.questions.length;
    }
    return counts;
  }, [quizzes]);

  const handleSignIn = async () => {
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

  const handleSignOut = async () => {
    setAuthBusy(true);
    setActionError(null);
    try {
      await onSignOutCommunity();
      setActiveQuiz(null);
      setAnswers({});
      setResult(null);
      setActiveDraftId(null);
    } catch {
      setActionError('Could not sign out right now.');
    } finally {
      setAuthBusy(false);
    }
  };

  const startFreshQuizSession = (quiz: McqQuiz) => {
    setActiveQuiz(quiz);
    setActiveDraftId(null);
    setAnswers({});
    setResult(null);
    setSaveStatusMessage(null);
    setActionError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resumeDraftAttempt = (quiz: McqQuiz, draft: QuizAttemptRecord) => {
    setActiveQuiz(quiz);
    setActiveDraftId(draft.id);
    setAnswers({ ...draft.answers });
    setResult(null);
    setSaveStatusMessage(
      `Resumed saved draft (${draft.attemptedCount} of ${quiz.questions.length} answered).`,
    );
    setActionError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openDraftAttemptForResume = (attempt: QuizAttemptRecord) => {
    const matchedQuiz = resolveQuizForSavedAttempt(
      quizzes,
      attempt,
      SUBJECT_MAP[attempt.subjectId]?.name || attempt.subjectId.toUpperCase(),
    );
    if (!matchedQuiz) {
      setActionError(
        'The source quiz JSON for this saved draft is no longer loaded in Drive.',
      );
      return;
    }
    resumeDraftAttempt(matchedQuiz, attempt);
  };

  const openCompletedAttemptReview = (attempt: QuizAttemptRecord) => {
    const matchedQuiz = resolveQuizForSavedAttempt(
      quizzes,
      attempt,
      SUBJECT_MAP[attempt.subjectId]?.name || attempt.subjectId.toUpperCase(),
    );

    if (!matchedQuiz) {
      setActionError(
        'The source quiz JSON for this historical attempt is no longer loaded in Drive.',
      );
      return;
    }

    const evalResult = evaluateMcqQuiz(matchedQuiz, attempt.answers);
    setActiveQuiz(matchedQuiz);
    setActiveDraftId(null);
    setAnswers({ ...attempt.answers });
    setResult(evalResult);
    setSaveStatusMessage(
      `Viewing saved attempt from ${new Date(attempt.updatedAtMs).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}.`,
    );
    setActionError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleTopic = (topic: string) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic],
    );
  };

  const handleStartChapterQuiz = () => {
    const built = buildChapterQuiz(subjectQuizzes, {
      subjectId: selectedSubjectId,
      subjectName: activeSubject.name,
      selectedTopics,
      carveOutsOnly,
      maxQuestions: chapterLimit > 0 ? chapterLimit : undefined,
      questionPredicate: (q) =>
        Boolean(chapterStatusFilters[getQuizQuestionStatusInfo(q, questionStatusMap).status]),
    });
    if (!built) {
      setActionError(
        selectedTopicsPoolQuestions.length > 0
          ? 'No questions match the selected attempt status checkboxes. Enable another status above to start.'
          : 'Select at least one chapter/standard or toggle Carve-Outs to start.',
      );
      return;
    }
    startFreshQuizSession(built);
  };

  const handleStartRandomQuiz = () => {
    const built = buildRandomQuiz(subjectQuizzes, {
      subjectId: selectedSubjectId,
      subjectName: activeSubject.name,
      questionCount: randomCount,
      questionPredicate: (q) =>
        Boolean(randomStatusFilters[getQuizQuestionStatusInfo(q, questionStatusMap).status]),
    });
    if (!built) {
      setActionError(
        'No questions match the selected status pool checkboxes. Enable at least one non-empty status above.',
      );
      return;
    }
    startFreshQuizSession(built);
  };

  const handleChooseOption = (questionId: string, optionIdx: number) => {
    if (result) return;
    setAnswers((prev) => ({ ...prev, [questionId]: optionIdx }));
    setSaveStatusMessage(null);
  };

  const upsertLocalAttempt = (saved: QuizAttemptRecord) => {
    setAttempts((prev) => {
      const filtered = prev.filter((a) => a.id !== saved.id);
      return [saved, ...filtered].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    });
  };

  const handleSaveProgress = async () => {
    if (!communityUser || !activeQuiz || result) return;
    setIsSavingDraft(true);
    setActionError(null);
    setSaveStatusMessage(null);
    try {
      const saved = await saveQuizProgressDraft({
        user: communityUser,
        quiz: activeQuiz,
        answers,
        existingDraftId: activeDraftId,
      });
      setActiveDraftId(saved.id);
      upsertLocalAttempt(saved);
      setSaveStatusMessage(
        `Progress saved to your account (${saved.attemptedCount} of ${activeQuiz.questions.length} answered).`,
      );
    } catch {
      setActionError('Could not save draft progress to Firebase. Please try again.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!communityUser || !activeQuiz) return;
    const evaluation = evaluateMcqQuiz(activeQuiz, answers);
    setResult(evaluation);
    setIsSubmitting(true);
    setActionError(null);
    setSaveStatusMessage(null);

    try {
      const saved = await submitQuizAttempt({
        user: communityUser,
        quiz: activeQuiz,
        answers,
        evaluation,
        existingDraftId: activeDraftId,
      });
      setActiveDraftId(null);
      upsertLocalAttempt(saved);
      setSaveStatusMessage(
        `Result saved (${evaluation.earnedMarks}/${evaluation.totalMarks} marks · ${evaluation.percentage}%). You can revisit ${formatIsoDateReadable(saved.quizDate)} anytime.`,
      );
    } catch {
      setActionError(
        'Your score is shown below, but saving to Firebase failed. Please check your connection and retry.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetakeActiveQuiz = () => {
    if (!activeQuiz) return;
    setAnswers({});
    setResult(null);
    setActiveDraftId(null);
    setSaveStatusMessage(null);
    setActionError(null);
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    try {
      await deleteQuizAttempt(attemptId);
      setAttempts((prev) => prev.filter((a) => a.id !== attemptId));
      setConfirmDeleteId(null);
    } catch {
      setActionError('Could not delete that saved attempt.');
    }
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(GEMINI_QUIZ_JSON_TEMPLATE);
      setCopiedSchema(true);
      window.setTimeout(() => setCopiedSchema(false), 2500);
    } catch {
      setCopiedSchema(false);
    }
  };

  // --- Question Concern & Admin Official Remark Handlers ---
  const handleSubmitQuestionReport = async (payload: QuestionReportSubmitPayload) => {
    if (!communityUser || !activeQuiz) return;
    const created = await submitQuestionReport({
      user: communityUser,
      questionKey: payload.questionKey,
      subjectId: activeQuiz.subjectId,
      quizDate: payload.quizDate,
      questionNo: payload.questionNo,
      questionSnippet: payload.questionSnippet,
      standardRef: payload.standardRef,
      issueCategory: payload.issueCategory,
      concernText: payload.concernText,
    });
    setUserReports((prev) => [created, ...prev]);
    if (isAdmin) {
      setAdminReports((prev) => sortQuestionReportsForAdmin([created, ...prev]));
    }
  };

  const handleWithdrawQuestionReport = async (reportId: string) => {
    await withdrawQuestionReport(reportId);
    setUserReports((prev) => prev.filter((r) => r.id !== reportId));
    setAdminReports((prev) => prev.filter((r) => r.id !== reportId));
  };

  const handleSaveAdminDirectRemark = async (payload: AdminDirectRemarkPayload) => {
    if (!communityUser || !activeQuiz || !isAdmin) return;
    const existing = remarksByQuestionKey[payload.questionKey];
    const saved = await upsertQuestionRemarkAsAdmin({
      adminUser: communityUser,
      questionKey: payload.questionKey,
      subjectId: activeQuiz.subjectId,
      quizDate: payload.quizDate,
      questionNo: payload.questionNo,
      questionSnippet: payload.questionSnippet,
      remarkType: payload.remarkType,
      remarkText: payload.remarkText,
      sourceMode: existing?.creditedUserName ? 'admin_modified' : 'admin_custom',
      creditedUserName: existing?.creditedUserName || '',
      sourceReportId: existing?.sourceReportId || '',
      isActive: payload.isActive,
    });
    setRemarksByQuestionKey((prev) => ({ ...prev, [saved.questionKey]: saved }));
  };

  const handleDeleteAdminRemark = async (questionKey: string) => {
    if (!isAdmin) return;
    await deleteQuestionRemarkAsAdmin(questionKey);
    setRemarksByQuestionKey((prev) => {
      const next = { ...prev };
      delete next[questionKey];
      return next;
    });
  };

  const handleRefreshAdminQueue = async () => {
    if (!isAdmin) return;
    setLoadingAdminQueue(true);
    try {
      const [allReps, allRemarks] = await Promise.all([
        fetchAllQuestionReportsForAdmin(),
        fetchPublishedQuestionRemarks(),
      ]);
      setAdminReports(allReps);
      setRemarksByQuestionKey(allRemarks);
    } finally {
      setLoadingAdminQueue(false);
    }
  };

  const handleAcceptAndPublishRemark = async (payload: AcceptAndPublishPayload) => {
    if (!communityUser || !isAdmin) return;
    const { updatedReport, publishedRemark } = await acceptReportAndPublishRemarkAsAdmin({
      adminUser: communityUser,
      ...payload,
    });
    setAdminReports((prev) =>
      sortQuestionReportsForAdmin(
        prev.map((r) => (r.id === updatedReport.id ? updatedReport : r)),
      ),
    );
    setUserReports((prev) =>
      prev.map((r) => (r.id === updatedReport.id ? updatedReport : r)),
    );
    setRemarksByQuestionKey((prev) => ({
      ...prev,
      [publishedRemark.questionKey]: publishedRemark,
    }));
  };

  const handleResolveReportStatusOnly = async (params: {
    reportId: string;
    status: QuestionReportStatus;
    adminResolutionNote: string;
  }) => {
    if (!isAdmin) return;
    await resolveReportStatusAsAdmin(params);
    const now = Date.now();
    setAdminReports((prev) =>
      sortQuestionReportsForAdmin(
        prev.map((r) =>
          r.id === params.reportId
            ? {
                ...r,
                status: params.status,
                adminResolutionNote: params.adminResolutionNote,
                updatedAtMs: now,
              }
            : r,
        ),
      ),
    );
    setUserReports((prev) =>
      prev.map((r) =>
        r.id === params.reportId
          ? {
              ...r,
              status: params.status,
              adminResolutionNote: params.adminResolutionNote,
              updatedAtMs: now,
            }
          : r,
      ),
    );
  };

  const handleUpdateAdminRemark = async (params: {
    remark: QuizQuestionRemarkRecord;
    remarkType: QuestionRemarkType;
    remarkText: string;
    isActive: boolean;
  }) => {
    if (!communityUser || !isAdmin) return;
    const saved = await upsertQuestionRemarkAsAdmin({
      adminUser: communityUser,
      questionKey: params.remark.questionKey,
      subjectId: params.remark.subjectId,
      quizDate: params.remark.quizDate,
      questionNo: params.remark.questionNo,
      questionSnippet: params.remark.questionSnippet,
      remarkType: params.remarkType,
      remarkText: params.remarkText,
      sourceMode:
        params.remark.sourceMode === 'user_verified' &&
        params.remarkText.trim() !== params.remark.remarkText.trim()
          ? 'admin_modified'
          : params.remark.sourceMode,
      creditedUserName: params.remark.creditedUserName,
      sourceReportId: params.remark.sourceReportId,
      isActive: params.isActive,
    });
    setRemarksByQuestionKey((prev) => ({ ...prev, [saved.questionKey]: saved }));
  };

  const completedSubjectAttempts = useMemo(
    () => subjectAttempts.filter((a) => a.status === 'completed'),
    [subjectAttempts],
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header Banner */}
      <header
        data-tour="quiz-header"
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              CA Final Weekly Pop Quiz
            </h1>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {subjectQuizzes.length} {subjectQuizzes.length === 1 ? 'date' : 'dates'} ·{' '}
              {topicInfo.totalQuestionPool} questions in {activeSubject.shortName}
            </span>
          </div>
          <p className="text-sm text-slate-600 max-w-2xl">
            Practice integrated case-study and standalone MCQs from{' '}
            <span className="font-mono text-slate-800">Subject &gt; Quizzes</span> by calendar date,
            specific Ind AS / chapter, or cross-date random mix — with your progress and scores
            saved to your account.
          </p>
        </div>

        {authReady && communityUser && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">{publicUserName}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              <span className="font-mono tabular-nums">
                {completedSubjectAttempts.length} completed
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={authBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        )}
      </header>

      {/* Subject Switcher Bar */}
      {!activeQuiz && (
        <div
          role="tablist"
          aria-label="Filter quizzes by CA Final subject"
          className="flex flex-wrap items-center gap-2"
        >
          {SUBJECTS.map((subj) => {
            const isSelected = subj.id === selectedSubjectId;
            const stats = quizCountBySubject[subj.id];
            return (
              <button
                key={subj.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedSubjectId(subj.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span>{subj.name}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    isSelected ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  {stats.questionCount}Q
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Global Error Notice */}
      {(attemptsError || (actionError && !activeQuiz)) && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-sm text-red-800"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{actionError || attemptsError}</span>
        </div>
      )}

      {/* Login Gate when user is NOT signed in */}
      {authReady && !communityUser ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-6">
          <div className="max-w-xl mx-auto text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mx-auto">
              <Calendar className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Sign in to Attempt Quizzes &amp; Track Results
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Your in-progress answers and completed scores are saved privately in your account so
              you can revisit any date on the calendar to review your mistakes and ICAI standard
              explanations.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>{authBusy ? 'Signing in...' : 'Sign in to Start'}</span>
              </button>
            </div>
          </div>

          {/* Lightweight Preview of Loaded Quiz Bank for Selected Subject */}
          <div className="pt-6 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-6 text-left">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                Date-Wise Calendar
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {subjectQuizzes.length > 0
                  ? `${subjectQuizzes.length} weekly quiz ${
                      subjectQuizzes.length === 1 ? 'date' : 'dates'
                    } ready in ${activeSubject.shortName} (latest: ${formatIsoDateReadable(
                      subjectQuizzes[0].publishedDate,
                    )}).`
                  : `Upload weekly JSON files to ${activeSubject.shortName} > Quizzes to populate dates.`}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                Chapter &amp; Standard Focus
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {topicInfo.topics.length > 0
                  ? `${topicInfo.topics.length} standards/chapters indexed (${topicInfo.topics
                      .slice(0, 3)
                      .map((t) => t.topic)
                      .join(', ')}${topicInfo.topics.length > 3 ? '...' : ''}).`
                  : 'Filter MCQs by specific Ind AS, SA, or chapters once quizzes are uploaded.'}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Shuffle className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                Cross-Date Random Mix
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Generate mixed revision quizzes randomly sampled across multiple dates while keeping
                case-study scenarios intact.
              </p>
            </div>
          </div>
        </section>
      ) : activeQuiz ? (
        /* Active Quiz Runner / Saved Results View */
        <QuizRunnerPanel
          quiz={activeQuiz}
          answers={answers}
          result={result}
          isSavingDraft={isSavingDraft}
          isSubmitting={isSubmitting}
          saveStatusMessage={saveStatusMessage}
          actionError={actionError}
          isAdmin={isAdmin}
          remarksByQuestionKey={remarksByQuestionKey}
          userReportsByQuestionKey={userReportsByQuestionKey}
          onChooseOption={handleChooseOption}
          onSaveProgress={() => void handleSaveProgress()}
          onSubmitQuiz={() => void handleSubmitQuiz()}
          onRetakeQuiz={handleRetakeActiveQuiz}
          onSubmitQuestionReport={handleSubmitQuestionReport}
          onWithdrawQuestionReport={handleWithdrawQuestionReport}
          onSaveAdminRemark={handleSaveAdminDirectRemark}
          onDeleteAdminRemark={handleDeleteAdminRemark}
          onBackToBrowser={() => {
            setActiveQuiz(null);
            setResult(null);
            setAnswers({});
            setActiveDraftId(null);
            setSaveStatusMessage(null);
            setActionError(null);
          }}
        />
      ) : (
        /* Signed-In Quiz Selector & Builders */
        <div className="space-y-6">
          {/* Mode Segmented Control */}
          <div
            data-tour="quiz-mode-tabs"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl"
          >
            {(
              [
                { id: 'calendar' as const, label: 'Date-Wise Calendar', icon: Calendar },
                { id: 'chapter' as const, label: 'Chapter / Standard Quiz', icon: Layers },
                { id: 'random' as const, label: 'Random Quiz', icon: Shuffle },
                ...(isAdmin
                  ? [
                      {
                        id: 'admin_reviews' as const,
                        label:
                          pendingAdminReportsCount > 0
                            ? `Admin Reviews (${pendingAdminReportsCount})`
                            : 'Admin Reviews',
                        icon: ShieldCheck,
                      },
                    ]
                  : []),
              ]
            ).map((tab) => {
              const Icon = tab.icon;
              const active = builderTab === tab.id;
              const tabTourId =
                tab.id === 'chapter'
                  ? 'quiz-tab-chapter'
                  : tab.id === 'random'
                    ? 'quiz-tab-random'
                    : tab.id === 'admin_reviews'
                      ? 'quiz-tab-admin-reviews'
                      : undefined;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-tour={tabTourId}
                  onClick={() => setBuilderTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {isAdmin && builderTab === 'admin_reviews' ? (
            <QuizAdminReviewPanel
              reports={adminReports}
              remarksByQuestionKey={remarksByQuestionKey}
              loading={loadingAdminQueue}
              onRefresh={handleRefreshAdminQueue}
              onAcceptAndPublish={handleAcceptAndPublishRemark}
              onResolveStatusOnly={handleResolveReportStatusOnly}
              onDeleteReport={handleWithdrawQuestionReport}
              onUpdateRemark={handleUpdateAdminRemark}
              onDeleteRemark={handleDeleteAdminRemark}
            />
          ) : subjectQuizzes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-2">
              <p className="text-base font-bold text-slate-900">
                No weekly quizzes found for {activeSubject.name} yet
              </p>
              <p className="text-sm text-slate-600 max-w-lg mx-auto">
                Save your weekly JSON quiz files inside{' '}
                <span className="font-mono text-slate-800">
                  {activeSubject.name} &gt; Quizzes
                </span>{' '}
                on Google Drive and they will appear automatically on the calendar here.
              </p>
            </div>
          ) : (
            <>
              {/* MODE 1: DATE-WISE CALENDAR */}
              {builderTab === 'calendar' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div data-tour="quiz-calendar" className="lg:col-span-5">
                    <QuizCalendarWidget
                      year={calMonth.year}
                      monthIndex={calMonth.monthIndex}
                      selectedDate={selectedDate}
                      quizzes={subjectQuizzes}
                      attempts={subjectAttempts}
                      onChangeMonth={setCalMonth}
                      onSelectDate={setSelectedDate}
                    />
                  </div>

                  <div data-tour="quiz-date-panel" className="lg:col-span-7 space-y-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
                        <div>
                          <p className="text-xs font-mono text-[#2563EB] font-semibold">
                            Selected Date
                          </p>
                          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                            {formatIsoDateReadable(selectedDate)}
                          </h2>
                        </div>
                        <span className="text-xs font-mono text-slate-500 tabular-nums">
                          {selectedDateQuizzes.length}{' '}
                          {selectedDateQuizzes.length === 1 ? 'quiz' : 'quizzes'} published
                        </span>
                      </div>

                      {selectedDateQuizzes.length === 0 ? (
                        <div className="py-6 text-center space-y-2">
                          <p className="text-sm font-medium text-slate-700">
                            No {activeSubject.shortName} quiz published on{' '}
                            {formatIsoDateReadable(selectedDate)}.
                          </p>
                          <p className="text-xs text-slate-500">
                            Pick any highlighted date on the calendar or use the quick date chips to
                            open a weekly quiz or check saved results.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {selectedDateQuizzes.map((quiz) => {
                            const quizAttempts = selectedDateAttempts.filter(
                              (a) => a.quizId === quiz.quizId || a.mode === 'date',
                            );
                            const latestCompleted = quizAttempts.find(
                              (a) => a.status === 'completed',
                            );
                            const latestDraft = quizAttempts.find(
                              (a) => a.status === 'in_progress',
                            );
                            const coveredTopics = Object.keys(quiz.topicFocus || {});

                            return (
                              <article
                                key={quiz.quizId}
                                className="rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4"
                              >
                                <div className="space-y-1.5">
                                  <p className="text-xs font-mono text-slate-500 tabular-nums">
                                    {quiz.questions.length} Questions · {quiz.totalMarks} Marks ·
                                    ~{quiz.durationMinutes} min
                                    {quiz.structureSummary && quiz.structureSummary.caseStudies > 0
                                      ? ` · ${quiz.structureSummary.caseStudies} Case Studies`
                                      : ''}
                                  </p>
                                  <h3 className="text-base font-bold text-slate-900 leading-snug">
                                    {quiz.title}
                                  </h3>
                                  {coveredTopics.length > 0 && (
                                    <p className="text-xs text-slate-600 leading-relaxed">
                                      <span className="font-semibold text-slate-700">
                                        Topics covered:{' '}
                                      </span>
                                      {coveredTopics.slice(0, 10).join(', ')}
                                      {coveredTopics.length > 10
                                        ? ` +${coveredTopics.length - 10} more`
                                        : ''}
                                    </p>
                                  )}
                                  {quiz.carveOutsTested && quiz.carveOutsTested.length > 0 && (
                                    <p className="text-xs text-slate-500">
                                      Includes {quiz.carveOutsTested.length} Ind AS Carve-Out /
                                      Carve-In checkpoints.
                                    </p>
                                  )}
                                </div>

                                {/* Saved Attempt Status Box */}
                                {latestCompleted && (
                                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="space-y-0.5">
                                      <p className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                                        <CheckCircle2
                                          className="w-3.5 h-3.5 text-emerald-600"
                                          aria-hidden="true"
                                        />
                                        Latest Saved Score: {latestCompleted.earnedMarks} /{' '}
                                        {latestCompleted.totalMarks} ({latestCompleted.percentage}%)
                                      </p>
                                      <p className="text-[11px] text-emerald-800/80 font-mono tabular-nums">
                                        {latestCompleted.correctCount} /{' '}
                                        {latestCompleted.totalQuestions} correct · Saved on{' '}
                                        {new Date(latestCompleted.updatedAtMs).toLocaleDateString(
                                          'en-IN',
                                          { day: 'numeric', month: 'short', year: 'numeric' },
                                        )}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => openCompletedAttemptReview(latestCompleted)}
                                      className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                    >
                                      View Saved Results
                                    </button>
                                  </div>
                                )}

                                {latestDraft && (
                                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="space-y-0.5">
                                      <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                                        <Clock
                                          className="w-3.5 h-3.5 text-amber-600"
                                          aria-hidden="true"
                                        />
                                        Saved Progress Draft ({latestDraft.attemptedCount} /{' '}
                                        {quiz.questions.length} answered)
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => resumeDraftAttempt(quiz, latestDraft)}
                                      className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                    >
                                      Resume Draft
                                    </button>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => startFreshQuizSession(quiz)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer"
                                  >
                                    {latestCompleted ? (
                                      <>
                                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Retake Quiz</span>
                                      </>
                                    ) : (
                                      <>
                                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Start Quiz</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}

                      {/* Any custom (Random / Chapter) attempts saved on this date */}
                      {selectedDateAttempts.filter((a) => a.mode !== 'date').length > 0 && (
                        <div className="pt-4 border-t border-slate-100 space-y-2.5">
                          <p className="text-xs font-semibold text-slate-700">
                            Custom &amp; Random Quizzes Taken on{' '}
                            {formatIsoDateReadable(selectedDate)}
                          </p>
                          <div className="space-y-2">
                            {selectedDateAttempts
                              .filter((a) => a.mode !== 'date')
                              .map((att) => (
                                <div
                                  key={att.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 truncate">
                                      {att.quizTitle}
                                    </p>
                                    <p className="text-slate-500 font-mono tabular-nums">
                                      {att.status === 'completed'
                                        ? `${att.earnedMarks}/${att.totalMarks} (${att.percentage}%)`
                                        : `Draft (${att.attemptedCount}/${att.totalQuestions})`}
                                    </p>
                                  </div>
                                  {att.status === 'completed' ? (
                                    <button
                                      type="button"
                                      onClick={() => openCompletedAttemptReview(att)}
                                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition-colors cursor-pointer"
                                    >
                                      Review
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openDraftAttemptForResume(att)}
                                      className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold transition-colors cursor-pointer"
                                    >
                                      Resume Draft
                                    </button>
                                  )}
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* MODE 2: CHAPTER / STANDARD / MODULE QUIZ BUILDER */}
              {builderTab === 'chapter' && (
                <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                  {/* Saved In-Progress Chapter Drafts Banner */}
                  {inProgressChapterDrafts.length > 0 && (
                    <div className="rounded-xl bg-amber-50/75 border border-amber-200 p-3.5 space-y-2">
                      <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        <span>
                          Saved Chapter Quiz Draft{inProgressChapterDrafts.length === 1 ? '' : 's'} (
                          {inProgressChapterDrafts.length})
                        </span>
                      </p>
                      <div className="space-y-2">
                        {inProgressChapterDrafts.slice(0, 3).map((draft) => (
                          <div
                            key={draft.id}
                            className="flex flex-wrap items-center justify-between gap-2 bg-white/90 border border-amber-200/80 rounded-lg px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">
                                {draft.quizTitle}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {draft.attemptedCount} / {draft.totalQuestions} answered · Saved{' '}
                                {formatIsoDateReadable(draft.quizDate)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => openDraftAttemptForResume(draft)}
                              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Resume Draft
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div className="space-y-1">
                      <h2 className="text-lg font-bold text-slate-900">
                        Build a Chapter / Standard Quiz ({activeSubject.shortName})
                      </h2>
                      <p className="text-xs text-slate-600">
                        Pick one or more standards/chapters from across all loaded{' '}
                        {activeSubject.shortName} weekly quizzes, then filter by unsaved, draft, or
                        already-submitted questions below.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedTopics(topicInfo.topics.map((t) => t.topic))}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTopics([]);
                          setCarveOutsOnly(false);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {/* Topic Selection Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {topicInfo.topics.map((item) => {
                      const active = selectedTopics.includes(item.topic);
                      const counts = topicStatusCountsMap[item.topic];
                      const hasSavedActivity =
                        counts && (counts.submitted > 0 || counts.saved_draft > 0);
                      return (
                        <button
                          key={item.topic}
                          type="button"
                          onClick={() => handleToggleTopic(item.topic)}
                          aria-pressed={active}
                          className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                              : 'bg-slate-50/70 border-slate-200 text-slate-800 hover:border-slate-300'
                          }`}
                        >
                          <p className="text-xs font-semibold truncate">{item.topic}</p>
                          <p
                            className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                              active ? 'text-[#2563EB]' : 'text-slate-500'
                            }`}
                          >
                            {item.questionCount} {item.questionCount === 1 ? 'question' : 'questions'}
                            {hasSavedActivity && (
                              <>
                                {' · '}
                                {counts.submitted > 0 ? `${counts.submitted} done` : ''}
                                {counts.submitted > 0 && counts.saved_draft > 0 ? ', ' : ''}
                                {counts.saved_draft > 0 ? `${counts.saved_draft} draft` : ''}
                              </>
                            )}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Attempt Status Inclusion Checkboxes (matches Descriptive Lab) */}
                  <div className="pt-4 border-t border-slate-100 space-y-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Include questions by attempt status
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Uncheck <span className="font-medium text-slate-700">Saved Draft</span> to
                        skip questions already answered in another unsubmitted draft.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      {(
                        [
                          {
                            key: 'unanswered',
                            label: 'Unsaved / Unanswered',
                            count:
                              selectedTopicsPoolQuestions.length > 0
                                ? selectedTopicsStatusCounts.unanswered
                                : subjectStatusCounts.unanswered,
                          },
                          {
                            key: 'saved_draft',
                            label: 'Saved Draft · Not Submitted',
                            count:
                              selectedTopicsPoolQuestions.length > 0
                                ? selectedTopicsStatusCounts.saved_draft
                                : subjectStatusCounts.saved_draft,
                          },
                          {
                            key: 'submitted',
                            label: 'Submitted · Reattempt',
                            count:
                              selectedTopicsPoolQuestions.length > 0
                                ? selectedTopicsStatusCounts.submitted
                                : subjectStatusCounts.submitted,
                          },
                        ] as const
                      ).map(({ key, label, count }) => (
                        <label
                          key={key}
                          className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={chapterStatusFilters[key]}
                            onChange={(e) =>
                              setChapterStatusFilters((prev) => ({
                                ...prev,
                                [key]: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer"
                          />
                          <span>
                            {label}{' '}
                            <span className="font-mono tabular-nums text-slate-500">({count})</span>
                          </span>
                        </label>
                      ))}
                    </div>

                    {selectedTopicsPoolQuestions.length > 0 && matchingChapterQuestionCount === 0 && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                        <span>
                          All {selectedTopicsPoolQuestions.length} matching question
                          {selectedTopicsPoolQuestions.length === 1 ? '' : 's'} are currently
                          filtered out by your status checkboxes above.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setChapterStatusFilters({
                              unanswered: true,
                              saved_draft: true,
                              submitted: true,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Include All Statuses
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Carve-Outs Filter, Question Cap & Launch */}
                  <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-4">
                      {topicInfo.carveOutCount > 0 && (
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={carveOutsOnly}
                            onChange={(e) => setCarveOutsOnly(e.target.checked)}
                            className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                          />
                          <span>
                            Ind AS Carve-Outs &amp; Carve-Ins only ({topicInfo.carveOutCount} Qs)
                          </span>
                        </label>
                      )}

                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <label htmlFor="chapter-limit-select" className="font-medium">
                          Max questions:
                        </label>
                        <select
                          id="chapter-limit-select"
                          value={chapterLimit}
                          onChange={(e) => setChapterLimit(Number(e.target.value))}
                          className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900"
                        >
                          <option value={0}>All matching</option>
                          <option value={10}>10 Questions</option>
                          <option value={15}>15 Questions</option>
                          <option value={20}>20 Questions</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleStartChapterQuiz}
                      disabled={matchingChapterQuestionCount === 0}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <BookOpen className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {matchingChapterQuestionCount > 0
                          ? `Start Chapter Quiz (${
                              chapterLimit > 0
                                ? Math.min(chapterLimit, matchingChapterQuestionCount)
                                : matchingChapterQuestionCount
                            } Qs)`
                          : selectedTopicsPoolQuestions.length > 0
                            ? 'No Matching Status Selected'
                            : 'Select Chapters to Start'}
                      </span>
                    </button>
                  </div>
                </section>
              )}

              {/* MODE 3: CROSS-DATE RANDOM QUIZ GENERATOR */}
              {builderTab === 'random' && (
                <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                  <div className="space-y-1">
                    <h2 className="text-lg font-bold text-slate-900">
                      Random Cross-Date Quiz ({activeSubject.shortName})
                    </h2>
                    <p className="text-sm text-slate-600 max-w-2xl">
                      Draws questions at random across all {subjectQuizzes.length}{' '}
                      {subjectQuizzes.length === 1 ? 'date' : 'dates'} ({topicInfo.totalQuestionPool}{' '}
                      total questions available). Any case-study question picked automatically brings
                      its full case scenario with it.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-700">Number of questions</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {[10, 15, 20, 30, topicInfo.totalQuestionPool]
                        .filter((n, idx, arr) => n > 0 && arr.indexOf(n) === idx)
                        .map((count) => {
                          const capped = Math.min(count, topicInfo.totalQuestionPool);
                          const isAll = count === topicInfo.totalQuestionPool;
                          const active = randomCount === capped;
                          return (
                            <button
                              key={count}
                              type="button"
                              onClick={() => setRandomCount(capped)}
                              className={`px-3.5 py-2 rounded-xl text-xs font-semibold font-mono tabular-nums transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#2563EB] text-white'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              {isAll ? `All (${capped})` : `${capped} Qs`}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <p className="text-xs font-semibold text-slate-700">Draw randomly from</p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      {(
                        [
                          {
                            key: 'unanswered',
                            label: 'Unsaved / Unanswered',
                            count: subjectStatusCounts.unanswered,
                          },
                          {
                            key: 'saved_draft',
                            label: 'Saved Draft · Not Submitted',
                            count: subjectStatusCounts.saved_draft,
                          },
                          {
                            key: 'submitted',
                            label: 'Submitted · Reattempt',
                            count: subjectStatusCounts.submitted,
                          },
                        ] as const
                      ).map(({ key, label, count }) => (
                        <label
                          key={key}
                          className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={randomStatusFilters[key]}
                            onChange={(e) =>
                              setRandomStatusFilters((prev) => ({
                                ...prev,
                                [key]: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer"
                          />
                          <span>
                            {label}{' '}
                            <span className="font-mono tabular-nums text-slate-500">({count})</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Eligible pool: {filteredRandomPoolCount} question
                      {filteredRandomPoolCount === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleStartRandomQuiz}
                      disabled={filteredRandomPoolCount === 0}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Shuffle className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {filteredRandomPoolCount > 0
                          ? `Generate & Start Random Quiz (${Math.min(
                              randomCount,
                              filteredRandomPoolCount,
                            )} Qs)`
                          : 'No Matching Status Selected'}
                      </span>
                    </button>
                  </div>
                </section>
              )}

              {/* Saved Attempts History */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <History className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <span>Your Saved {activeSubject.shortName} Attempts</span>
                  </h2>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {loadingAttempts ? 'Loading...' : `${subjectAttempts.length} saved`}
                  </span>
                </div>

                {subjectAttempts.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No saved {activeSubject.shortName} quiz attempts yet. Start a date-wise,
                    chapter-wise, or random quiz above to track your scores here.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {subjectAttempts.slice(0, 12).map((att) => (
                      <div
                        key={att.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {att.quizTitle}
                          </p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            {formatIsoDateReadable(att.quizDate)} ·{' '}
                            {att.mode === 'date'
                              ? 'Weekly Date Quiz'
                              : att.mode === 'chapter'
                                ? 'Chapter Mix'
                                : 'Random Mix'}{' '}
                            ·{' '}
                            {att.status === 'completed'
                              ? `${att.earnedMarks}/${att.totalMarks} marks (${att.percentage}%)`
                              : `Draft (${att.attemptedCount}/${att.totalQuestions} answered)`}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {att.status === 'completed' ? (
                            <button
                              type="button"
                              onClick={() => openCompletedAttemptReview(att)}
                              className="px-3 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] text-xs font-semibold transition-colors cursor-pointer"
                            >
                              View Results
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openDraftAttemptForResume(att)}
                              className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Resume
                            </button>
                          )}

                          {confirmDeleteId === att.id ? (
                            <span className="inline-flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => void handleDeleteAttempt(att.id)}
                                className="font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(att.id)}
                              aria-label={`Delete attempt ${att.quizTitle}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* Expandable JSON Schema Specification */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSchema((s) => !s)}
          aria-expanded={showSchema}
          className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <FileJson className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Weekly Drive JSON Quiz Format (Case Studies + Standalone MCQs)
              </p>
              <p className="text-xs text-slate-500">
                Save weekly JSON files inside{' '}
                <span className="font-mono text-slate-700">Subject &gt; Quizzes</span> in Drive to
                publish them automatically to the calendar.
              </p>
            </div>
          </div>
          {showSchema ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {showSchema && (
          <div className="border-t border-slate-200 p-5 sm:p-6 bg-slate-50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Naming convention:{' '}
                <span className="font-mono text-slate-700">
                  Subject / Quizzes / YYYY-MM-DD_Topic_Quiz.json
                </span>
              </p>
              <button
                type="button"
                onClick={() => void handleCopySchema()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{copiedSchema ? 'Copied Schema' : 'Copy JSON Template'}</span>
              </button>
            </div>
            <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {GEMINI_QUIZ_JSON_TEMPLATE}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
