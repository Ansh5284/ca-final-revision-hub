import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Calculator,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  FileUp,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { SUBJECTS, SUBJECT_MAP } from '../config/driveConfig';
import type {
  DecryptedVaultPayload,
  DescriptiveAnswerMode,
  DescriptiveEvaluation,
  DescriptiveQuestion,
  DescriptiveTestPaper,
  EncryptedVaultEntryMeta,
  PreparedAnswerAttachment,
  SubjectId,
} from '../types/archive';
import {
  analyzeDescriptiveAnswerWithGemini,
  listEncryptedVaultEntries,
  MAX_IMAGES_PER_QUESTION,
  prepareAnswerAttachments,
  saveSubmissionToEncryptedVault,
} from '../services/descriptiveService';
import type { SavedCalculationVariable } from '../utils/descriptiveCalc';
import {
  createEmptyAnswerPage,
  hydrateSegmentsFromVaultPayload,
  loadDraftPageFromStorage,
  saveDraftPageToStorage,
  serializeAnswerPageToMarkdown,
  type SheetSegment,
} from '../utils/descriptiveCanvas';
import {
  buildRandomDescriptiveTest,
  buildSingleQuestionTestPaper,
  buildStandardFilteredDescriptiveTest,
  computeDescriptiveTimerSeconds,
  extractDescriptiveTopics,
  formatTimerClock,
  searchDescriptiveSubParts,
  STANDARD_MINUTES_PER_MARK,
} from '../utils/descriptiveEngine';
import {
  DescriptiveCanvasEditor,
  type CanvasEditorHandle,
} from './DescriptiveCanvasEditor';
import { DescriptiveVaultDrawer } from './DescriptiveVaultDrawer';
import { FloatingCalculatorWidget } from './FloatingCalculatorWidget';
import { validateVaultPassphrase } from '../utils/vaultCrypto';

interface DescriptiveLabViewProps {
  descriptiveTests: DescriptiveTestPaper[];
  defaultSubjectId?: SubjectId;
  communityUser: User | null;
  authReady: boolean;
}

type HubMode = 'date' | 'standard' | 'random' | 'custom';

export const DescriptiveLabView: React.FC<DescriptiveLabViewProps> = ({
  descriptiveTests,
  defaultSubjectId = 'fr',
  communityUser,
  authReady,
}) => {
  // Hub Discovery State
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(defaultSubjectId);
  const [hubMode, setHubMode] = useState<HubMode>('date');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  const [randomCount, setRandomCount] = useState<number>(3);

  // Custom Question State
  const [customTitle, setCustomTitle] = useState('');
  const [customMarks, setCustomMarks] = useState(8);
  const [customPrompt, setCustomPrompt] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  // Active Exam Studio State
  const [activePaper, setActivePaper] = useState<DescriptiveTestPaper | null>(null);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [questionPinnedCompact, setQuestionPinnedCompact] = useState(false);
  const [showCommonScenario, setShowCommonScenario] = useState(true);

  // Per-question pages map (autosaved in memory + localStorage)
  const [pagesByQuestionId, setPagesByQuestionId] = useState<Record<string, SheetSegment[]>>({});
  const [lastSavedByQuestionId, setLastSavedByQuestionId] = useState<Record<string, string>>({});
  const [answerMode, setAnswerMode] = useState<DescriptiveAnswerMode>('typed');
  const [attachments, setAttachments] = useState<PreparedAnswerAttachment[]>([]);
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Exam Timer State
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(0);
  const [timerInitialSeconds, setTimerInitialSeconds] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [editingTimerMins, setEditingTimerMins] = useState(false);
  const [customTimerMinsInput, setCustomTimerMinsInput] = useState('');

  // Floating Calculator & Saved Variables (persisted across sub-parts in studio)
  const [calcOpen, setCalcOpen] = useState(false);
  const [savedVars, setSavedVars] = useState<SavedCalculationVariable[]>([]);

  // AI Evaluation & Encrypted Vault State
  const [evaluationsByQuestionId, setEvaluationsByQuestionId] = useState<
    Record<string, { evaluation: DescriptiveEvaluation; evaluatedAt: string }>
  >({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'report' | 'vault'>('report');
  const [vaultEntries, setVaultEntries] = useState<EncryptedVaultEntryMeta[]>([]);
  const [isLoadingVault, setIsLoadingVault] = useState(false);
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [isSavingVault, setIsSavingVault] = useState(false);
  const [vaultSaveBanner, setVaultSaveBanner] = useState<string | null>(null);
  const [passkeyModalOpen, setPasskeyModalOpen] = useState(false);
  const [passkeyModalInput, setPasskeyModalInput] = useState('');
  const [passkeyModalError, setPasskeyModalError] = useState<string | null>(null);

  const canvasEditorRef = useRef<CanvasEditorHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const subjectTests = useMemo(
    () =>
      descriptiveTests
        .filter((t) => t.subjectId === selectedSubjectId)
        .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)),
    [descriptiveTests, selectedSubjectId],
  );

  const subjectTopics = useMemo(() => extractDescriptiveTopics(subjectTests), [subjectTests]);

  const searchedSubParts = useMemo(
    () => searchDescriptiveSubParts(subjectTests, searchQuery),
    [subjectTests, searchQuery],
  );

  const activeQuestion: DescriptiveQuestion | null = activePaper
    ? activePaper.questions[activeQuestionIdx] || activePaper.questions[0] || null
    : null;

  const activeSegments: SheetSegment[] = useMemo(() => {
    if (!activeQuestion) return createEmptyAnswerPage('none').segments;
    return pagesByQuestionId[activeQuestion.id] || createEmptyAnswerPage(activeQuestion.id).segments;
  }, [activeQuestion, pagesByQuestionId]);

  const activeEvalRecord = activeQuestion ? evaluationsByQuestionId[activeQuestion.id] : undefined;

  // Load user's encrypted vault index when signed in
  const refreshVaultEntries = useCallback(async () => {
    if (!communityUser) {
      setVaultEntries([]);
      return;
    }
    setIsLoadingVault(true);
    try {
      const list = await listEncryptedVaultEntries(communityUser);
      setVaultEntries(list);
    } catch {
      // Ignore quietly if offline or vault not yet created
    } finally {
      setIsLoadingVault(false);
    }
  }, [communityUser]);

  useEffect(() => {
    if (authReady && communityUser) {
      void refreshVaultEntries();
    }
  }, [authReady, communityUser, refreshVaultEntries]);

  // Countdown Timer Effect
  useEffect(() => {
    if (!timerRunning || !activePaper) return;
    const id = window.setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, activePaper]);

  // Hydrate or load autosaved draft whenever switching to a question/sub-part
  const ensureQuestionPageLoaded = useCallback((questionId: string) => {
    setPagesByQuestionId((prev) => {
      if (prev[questionId]) return prev;
      const stored = loadDraftPageFromStorage(questionId);
      return {
        ...prev,
        [questionId]: stored ? stored.segments : createEmptyAnswerPage(questionId).segments,
      };
    });
  }, []);

  // Debounced autosave to localStorage whenever active page changes
  useEffect(() => {
    if (!activeQuestion) return;
    const currentSegs = pagesByQuestionId[activeQuestion.id];
    if (!currentSegs) return;
    const timer = window.setTimeout(() => {
      saveDraftPageToStorage(activeQuestion.id, currentSegs);
      setLastSavedByQuestionId((prev) => ({
        ...prev,
        [activeQuestion.id]: `Autosaved ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`,
      }));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [activeQuestion, pagesByQuestionId]);

  const startExamPaper = useCallback(
    (paper: DescriptiveTestPaper, startIdx = 0, isFullTest = true) => {
      const safeIdx = Math.min(Math.max(0, startIdx), paper.questions.length - 1);
      const firstQ = paper.questions[safeIdx];
      setActivePaper(paper);
      setActiveQuestionIdx(safeIdx);
      setAnswerMode('typed');
      setAttachments([]);
      setUploadNotes('');
      setUploadError(null);
      setAnalysisError(null);
      setVaultSaveBanner(null);
      setQuestionPinnedCompact(false);

      if (firstQ) {
        ensureQuestionPageLoaded(firstQ.id);
      }

      const secs = computeDescriptiveTimerSeconds({
        selectedMarks: isFullTest ? paper.totalMarks : firstQ?.marks || paper.totalMarks,
        testTimeMinutes: isFullTest ? paper.timeAllowedMinutes : null,
        isFullTest,
      });
      setTimerInitialSeconds(secs);
      setTimerSecondsLeft(secs);
      setTimerRunning(true);
    },
    [ensureQuestionPageLoaded],
  );

  // Switch between Question / Sub-part -> immediately autosave current page & open fresh/saved page
  const switchToQuestionIndex = useCallback(
    (nextIdx: number) => {
      if (!activePaper) return;
      if (nextIdx < 0 || nextIdx >= activePaper.questions.length) return;

      if (activeQuestion) {
        const currentSegs = pagesByQuestionId[activeQuestion.id];
        if (currentSegs) {
          saveDraftPageToStorage(activeQuestion.id, currentSegs);
          setLastSavedByQuestionId((prev) => ({
            ...prev,
            [activeQuestion.id]: `Autosaved ${new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}`,
          }));
        }
      }

      const nextQ = activePaper.questions[nextIdx];
      ensureQuestionPageLoaded(nextQ.id);
      setActiveQuestionIdx(nextIdx);
      setAttachments([]);
      setUploadNotes('');
      setUploadError(null);
      setAnalysisError(null);
      setVaultSaveBanner(null);
    },
    [activePaper, activeQuestion, pagesByQuestionId, ensureQuestionPageLoaded],
  );

  const handleManualSave = useCallback(() => {
    if (!activeQuestion) return;
    const currentSegs =
      pagesByQuestionId[activeQuestion.id] || createEmptyAnswerPage(activeQuestion.id).segments;
    saveDraftPageToStorage(activeQuestion.id, currentSegs);
    setLastSavedByQuestionId((prev) => ({
      ...prev,
      [activeQuestion.id]: `Saved ${new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}`,
    }));
  }, [activeQuestion, pagesByQuestionId]);

  const handleSegmentsChange = useCallback(
    (nextSegments: SheetSegment[]) => {
      if (!activeQuestion) return;
      setPagesByQuestionId((prev) => ({
        ...prev,
        [activeQuestion.id]: nextSegments,
      }));
    },
    [activeQuestion],
  );

  const handleFileSelection = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const targetMode = answerMode === 'pdf' ? 'pdf' : 'images';
    setUploadError(null);
    try {
      const prepared = await prepareAnswerAttachments(targetMode, Array.from(files));
      if (targetMode === 'pdf') {
        setAttachments(prepared);
      } else {
        setAttachments((prev) => [...prev, ...prepared].slice(0, MAX_IMAGES_PER_QUESTION));
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not prepare selected files.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRunAiAnalysis = async () => {
    if (!activeQuestion || !communityUser) return;
    setAnalysisError(null);

    const typedMd =
      answerMode === 'typed'
        ? serializeAnswerPageToMarkdown(activeSegments)
        : uploadNotes.trim();

    if (answerMode === 'typed' && typedMd.length < 25) {
      setAnalysisError('Write at least 25 characters on the answer sheet before analyzing.');
      return;
    }
    if (answerMode !== 'typed' && attachments.length === 0) {
      setAnalysisError(
        answerMode === 'pdf'
          ? 'Attach your answer PDF first.'
          : 'Attach 1 to 6 handwritten answer page photos first.',
      );
      return;
    }

    setIsAnalyzing(true);
    try {
      const res = await analyzeDescriptiveAnswerWithGemini({
        user: communityUser,
        question: activeQuestion,
        mode: answerMode,
        typedAnswer: typedMd,
        attachments,
      });
      setEvaluationsByQuestionId((prev) => ({
        ...prev,
        [activeQuestion.id]: { evaluation: res.evaluation, evaluatedAt: res.evaluatedAt },
      }));
      setDrawerInitialTab('report');
      setDrawerOpen(true);
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Could not run CA Craft AI analysis right now.',
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const executeEncryptedVaultSave = async (passphraseToUse: string) => {
    if (!activeQuestion || !communityUser) return;
    setIsSavingVault(true);
    setVaultSaveBanner(null);
    setAnalysisError(null);
    try {
      const typedMd =
        answerMode === 'typed'
          ? serializeAnswerPageToMarkdown(activeSegments)
          : uploadNotes.trim();
      await saveSubmissionToEncryptedVault({
        user: communityUser,
        passphrase: passphraseToUse,
        question: activeQuestion,
        mode: answerMode,
        typedAnswer: typedMd,
        canvasBlocks: answerMode === 'typed' ? activeSegments : undefined,
        savedVariables: savedVars,
        evaluation: activeEvalRecord?.evaluation,
        attachments: answerMode === 'typed' ? [] : attachments,
      });
      setVaultPassphrase(passphraseToUse);
      setVaultSaveBanner('Encrypted with your passkey and saved privately to Firebase.');
      await refreshVaultEntries();
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Failed to save encrypted answer to vault.',
      );
    } finally {
      setIsSavingVault(false);
    }
  };

  const handleRequestEncryptedSave = () => {
    if (vaultPassphrase.trim().length >= 8) {
      void executeEncryptedVaultSave(vaultPassphrase);
    } else {
      setPasskeyModalError(null);
      setPasskeyModalInput('');
      setPasskeyModalOpen(true);
    }
  };

  const handleLaunchCustomQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (customPrompt.trim().length < 20) {
      setCustomError('Enter the full question text (at least 20 characters).');
      return;
    }
    setCustomError(null);
    const subj = SUBJECT_MAP[selectedSubjectId];
    const safeMarks = Math.min(30, Math.max(2, Number(customMarks) || 8));
    const q: DescriptiveQuestion = {
      id: `custom_${selectedSubjectId}_${Date.now()}`,
      subjectId: selectedSubjectId,
      subjectName: subj.name,
      chapter: 'Custom Practice Question',
      standardRef: 'Custom Question',
      questionNo: 'Q1',
      questionRef: 'Custom Q1',
      marks: safeMarks,
      recommendedMinutes: Math.round(safeMarks * STANDARD_MINUTES_PER_MARK),
      title: customTitle.trim() || `${subj.shortName} Custom Question (${safeMarks}M)`,
      prompt: customPrompt.trim(),
      expectedKeyPoints: [],
      isCustom: true,
    };
    startExamPaper(buildSingleQuestionTestPaper(q), 0, false);
  };

  const handleLoadVaultPayload = (payload: DecryptedVaultPayload) => {
    const subj = SUBJECT_MAP[payload.subjectId] || SUBJECT_MAP.fr;
    const restoredQ: DescriptiveQuestion = {
      id: payload.questionId,
      subjectId: payload.subjectId,
      subjectName: payload.subjectName || subj.name,
      chapter: 'Vault Restored Answer',
      standardRef: 'Restored',
      questionRef: 'Restored',
      marks: payload.maxMarks || 8,
      recommendedMinutes: Math.round((payload.maxMarks || 8) * STANDARD_MINUTES_PER_MARK),
      title: payload.questionTitle,
      prompt: payload.questionPrompt,
      expectedKeyPoints: [],
    };
    const hydratedSegs = hydrateSegmentsFromVaultPayload(payload.canvasBlocks, payload.typedAnswer);
    setPagesByQuestionId((prev) => ({ ...prev, [restoredQ.id]: hydratedSegs }));
    if (payload.savedVariables) setSavedVars(payload.savedVariables);
    if (payload.evaluation) {
      setEvaluationsByQuestionId((prev) => ({
        ...prev,
        [restoredQ.id]: { evaluation: payload.evaluation!, evaluatedAt: payload.savedAt },
      }));
    }
    startExamPaper(buildSingleQuestionTestPaper(restoredQ), 0, false);
  };

  // =========================================================================
  // VIEW 1: DESCRIPTIVE TEST & QUESTION HUB (Date-Wise, Standard Search, Random, Custom)
  // =========================================================================
  if (!activePaper || !activeQuestion) {
    return (
      <div className="space-y-6">
        {/* Clean Header + Vault Access */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Descriptive Answer Lab
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Full-screen answer canvas, hand-drawable tables, floating Numpad calculator, and CA
              Craft AI step-marking.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setDrawerInitialTab('vault');
                setDrawerOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-300 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-700" />
              Private Vault ({vaultEntries.length})
            </button>
          </div>
        </div>

        {/* Subject Switcher Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SUBJECTS.map((subj) => {
            const count = descriptiveTests.filter((t) => t.subjectId === subj.id).length;
            const active = selectedSubjectId === subj.id;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => {
                  setSelectedSubjectId(subj.id);
                  setSearchQuery('');
                }}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {subj.shortName}
                <span className={`ml-1.5 font-mono ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Mode Selector Tabs + Search Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(
              [
                { id: 'date', label: 'Date-Wise Tests', icon: Calendar },
                { id: 'standard', label: 'Chapter / Standard', icon: Search },
                { id: 'random', label: 'Random Mix', icon: Shuffle },
                { id: 'custom', label: 'Custom Question', icon: Plus },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setHubMode(id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  hubMode === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {(hubMode === 'date' || hubMode === 'standard') && (
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search descriptive questions by standard or chapter"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Ind AS 116, Ind AS 103, SA 570..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
              />
            </div>
          )}
        </div>

        {/* HUB CONTENT BY MODE */}
        {hubMode === 'date' && (
          <div className="space-y-4">
            {searchQuery.trim() ? (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-500">
                  Showing {searchedSubParts.length} matching question
                  {searchedSubParts.length === 1 ? '' : 's'} for &ldquo;{searchQuery}&rdquo;
                </p>
                {searchedSubParts.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500 bg-white border border-slate-200 rounded-xl">
                    No descriptive questions matched &ldquo;{searchQuery}&rdquo; in{' '}
                    {SUBJECT_MAP[selectedSubjectId].name}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    {searchedSubParts.map((q) => (
                      <div
                        key={q.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-slate-900">
                              {q.questionRef || 'Q1'}
                            </span>
                            <span>·</span>
                            <span>{q.marks} Marks</span>
                            <span>·</span>
                            <span>{Math.round(q.marks * STANDARD_MINUTES_PER_MARK)} min</span>
                            {q.sourceTestDate && (
                              <>
                                <span>·</span>
                                <span>{q.sourceTestDate}</span>
                              </>
                            )}
                          </div>
                          <h3 className="text-sm font-semibold text-slate-900">{q.title}</h3>
                          <p className="text-xs text-slate-500 truncate">{q.standardRef}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            startExamPaper(buildSingleQuestionTestPaper(q), 0, false)
                          }
                          className="px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Practice ({Math.round(q.marks * STANDARD_MINUTES_PER_MARK)}m)
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : subjectTests.length === 0 ? (
              <div className="p-10 text-center bg-white border border-slate-200 rounded-xl space-y-2">
                <p className="text-sm font-semibold text-slate-800">
                  No descriptive JSON tests found yet for {SUBJECT_MAP[selectedSubjectId].name}
                </p>
                <p className="text-xs text-slate-500">
                  Upload a JSON paper into Google Drive under{' '}
                  <span className="font-mono">
                    {SUBJECT_MAP[selectedSubjectId].shortName} &gt; Descriptive
                  </span>{' '}
                  or paste any question in Custom Question mode.
                </p>
              </div>
            ) : (
              subjectTests.map((paper) => {
                const isExpanded = expandedTestId === paper.testId || subjectTests.length === 1;
                return (
                  <div
                    key={paper.testId}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-700">
                            {paper.publishedDate}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">{paper.totalMarks} Marks</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {paper.timeAllowedMinutes} min
                          </span>
                          <span>·</span>
                          <span>
                            {paper.totalQuestions}{' '}
                            {paper.totalQuestions === 1 ? 'Question' : 'Questions'} (
                            {paper.questions.length}{' '}
                            {paper.questions.length === 1 ? 'sub-part' : 'sub-parts'})
                          </span>
                        </div>
                        <h2 className="text-base font-bold text-slate-900">{paper.title}</h2>
                        <p className="text-xs text-slate-500">{paper.sourceLabel}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTestId(isExpanded ? '__none__' : paper.testId)
                          }
                          className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          Sub-parts
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => startExamPaper(paper, 0, true)}
                          className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Start Full Test ({paper.timeAllowedMinutes}m)
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-200 divide-y divide-slate-100 bg-slate-50/50">
                        {paper.questions.map((q, idx) => (
                          <div
                            key={q.id}
                            className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-white transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-slate-900">
                                  {q.questionRef || `Q${idx + 1}`}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="font-mono tabular-nums text-slate-600">
                                  {q.marks}M ({Math.round(q.marks * STANDARD_MINUTES_PER_MARK)}m)
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-600 truncate">{q.standardRef}</span>
                              </div>
                              <p className="text-xs text-slate-500 truncate mt-0.5">
                                {q.parentTitle || q.title}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  startExamPaper(buildSingleQuestionTestPaper(q), 0, false)
                                }
                                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:border-sky-500 hover:text-sky-700 text-slate-800 rounded-md cursor-pointer"
                              >
                                Solo ({Math.round(q.marks * STANDARD_MINUTES_PER_MARK)}m)
                              </button>
                              <button
                                type="button"
                                onClick={() => startExamPaper(paper, idx, true)}
                                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Open in Test →
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {hubMode === 'standard' && (
          <div className="space-y-4">
            {subjectTopics.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500 bg-white border border-slate-200 rounded-xl">
                No indexed standards available for {SUBJECT_MAP[selectedSubjectId].name} yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {subjectTopics
                  .filter(
                    (b) =>
                      !searchQuery.trim() ||
                      b.topic.toLowerCase().includes(searchQuery.trim().toLowerCase()),
                  )
                  .map((bucket) => (
                    <button
                      key={bucket.topic}
                      type="button"
                      onClick={() => {
                        const filtered = buildStandardFilteredDescriptiveTest(
                          subjectTests,
                          bucket.topic,
                          selectedSubjectId,
                        );
                        if (filtered) startExamPaper(filtered, 0, true);
                      }}
                      className="text-left p-4 bg-white border border-slate-200 hover:border-sky-500 rounded-xl transition-colors space-y-1 cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-slate-900">{bucket.topic}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {bucket.count} sub-part{bucket.count === 1 ? '' : 's'} · {bucket.totalMarks}{' '}
                        Marks · {Math.round(bucket.totalMarks * STANDARD_MINUTES_PER_MARK)} min
                      </p>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        {hubMode === 'random' && (
          <div className="p-6 bg-white border border-slate-200 rounded-xl space-y-4 max-w-xl">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Random Descriptive Mix Across All Dates
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Shuffles sub-parts from all loaded {SUBJECT_MAP[selectedSubjectId].name} tests and
                automatically sets the exam clock at 2.5 minutes per mark.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {[2, 3, 5, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRandomCount(n)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer ${
                    randomCount === n
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {n} Questions
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={subjectTests.length === 0}
              onClick={() => {
                const paper = buildRandomDescriptiveTest(
                  subjectTests,
                  selectedSubjectId,
                  randomCount,
                );
                if (paper) startExamPaper(paper, 0, true);
              }}
              className="px-4 py-2.5 text-xs font-semibold bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Launch Random Mix
            </button>
          </div>
        )}

        {hubMode === 'custom' && (
          <form
            onSubmit={handleLaunchCustomQuestion}
            className="p-6 bg-white border border-slate-200 rounded-xl space-y-4 max-w-2xl"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900">Paste Any ICAI / RTP / MTP Question</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Timer automatically allocates {Math.round((Number(customMarks) || 8) * STANDARD_MINUTES_PER_MARK)}{' '}
                minutes (2.5 min/mark).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 space-y-1">
                <span className="text-xs font-medium text-slate-700">Title (optional)</span>
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="e.g. Nov 2025 Q2(a) — Lease Modification"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700">Marks</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={customMarks}
                  onChange={(e) => setCustomMarks(Math.max(1, Number(e.target.value) || 4))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Question Text</span>
              <textarea
                rows={6}
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Paste the complete case scenario and required points..."
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
              />
            </label>
            {customError && <p className="text-xs text-rose-600">{customError}</p>}
            <button
              type="submit"
              className="px-4 py-2.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer"
            >
              Open in Exam Studio
            </button>
          </form>
        )}

        <DescriptiveVaultDrawer
          isOpen={drawerOpen}
          initialTab={drawerInitialTab}
          onClose={() => setDrawerOpen(false)}
          communityUser={communityUser}
          activeQuestion={null}
          evaluation={null}
          evaluatedAt={null}
          vaultEntries={vaultEntries}
          isLoadingVault={isLoadingVault}
          vaultPassphrase={vaultPassphrase}
          onUnlockPassphrase={setVaultPassphrase}
          onLockVault={() => setVaultPassphrase('')}
          onRefreshVault={refreshVaultEntries}
          onLoadDecryptedIntoStudio={handleLoadVaultPayload}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE EXAM STUDIO (Pinned Top Bar + Pinned Question + Full-Screen Canvas)
  // =========================================================================
  const timerIsUrgent = timerInitialSeconds > 0 && timerSecondsLeft <= Math.min(300, timerInitialSeconds * 0.15);

  return (
    <div
      data-testid="descriptive-exam-studio"
      className={
        isFullScreen
          ? 'fixed inset-0 z-40 bg-slate-50 overflow-y-auto flex flex-col'
          : 'flex flex-col space-y-3'
      }
    >
      {/* UNIFIED PINNED HEADER: Studio Bar + Collapsible Question Strip */}
      <div
        className={`sticky z-30 ${
          isFullScreen ? 'top-0 bg-white border-b border-slate-200 shadow-xs' : 'top-16 space-y-2'
        }`}
      >
        <div
          data-testid="pinned-studio-bar"
          className={`bg-white px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 ${
            isFullScreen ? 'border-b border-slate-200' : 'rounded-xl border border-slate-200 shadow-xs'
          }`}
        >
          {/* Left: Back + Question / Sub-part Navigator */}
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                handleManualSave();
                setIsFullScreen(false);
                setTimerRunning(false);
                setActivePaper(null);
              }}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
              title="Back to Descriptive Hub"
              aria-label="Back to Descriptive Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous question"
                disabled={activeQuestionIdx === 0}
                onClick={() => switchToQuestionIndex(activeQuestionIdx - 1)}
                className="p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 rounded cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <select
                aria-label="Switch question or sub-part"
                value={activeQuestionIdx}
                onChange={(e) => switchToQuestionIndex(Number(e.target.value))}
                className="px-2.5 py-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200/80 text-slate-900 rounded-md outline-none cursor-pointer max-w-[160px] sm:max-w-[260px]"
              >
                {activePaper.questions.map((q, idx) => (
                  <option key={q.id} value={idx}>
                    {q.questionRef || `Q${idx + 1}`} · {q.marks}M
                    {evaluationsByQuestionId[q.id] ? ' ✓' : ''}
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-label="Next question"
                disabled={activeQuestionIdx >= activePaper.questions.length - 1}
                onClick={() => switchToQuestionIndex(activeQuestionIdx + 1)}
                className="p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 rounded cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Right: Exam Timer + On-Demand Calculator + Report/Vault + Full Screen */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="flex items-center gap-1 px-2 py-1 bg-slate-100 rounded-lg text-xs">
              <Clock className={`w-3.5 h-3.5 ${timerIsUrgent ? 'text-rose-600' : 'text-slate-500'}`} />
              {editingTimerMins ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const mins = Math.min(240, Math.max(1, Number(customTimerMinsInput) || 15));
                    setTimerInitialSeconds(mins * 60);
                    setTimerSecondsLeft(mins * 60);
                    setEditingTimerMins(false);
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="number"
                    autoFocus
                    min={1}
                    max={240}
                    value={customTimerMinsInput}
                    onChange={(e) => setCustomTimerMinsInput(e.target.value)}
                    className="w-12 px-1 py-0.5 text-xs font-mono bg-white border border-slate-300 rounded"
                  />
                  <button type="submit" className="text-[11px] font-semibold text-sky-700 cursor-pointer">
                    Set
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  title="Click to edit timer minutes"
                  onClick={() => {
                    setCustomTimerMinsInput(String(Math.max(1, Math.ceil(timerSecondsLeft / 60))));
                    setEditingTimerMins(true);
                  }}
                  data-testid="exam-timer-clock"
                  className={`font-mono tabular-nums font-bold cursor-pointer ${
                    timerIsUrgent ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {formatTimerClock(timerSecondsLeft)}
                </button>
              )}
              <button
                type="button"
                aria-label={timerRunning ? 'Pause timer' : 'Start timer'}
                onClick={() => setTimerRunning((r) => !r)}
                className="p-0.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                aria-label="Reset timer"
                onClick={() => {
                  setTimerSecondsLeft(timerInitialSeconds);
                  setTimerRunning(false);
                }}
                className="p-0.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCalcOpen((o) => !o)}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                calcOpen
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Calculator</span>
              {savedVars.length > 0 && (
                <span className="font-mono text-[11px] opacity-80">({savedVars.length})</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawerInitialTab(activeEvalRecord ? 'report' : 'vault');
                setDrawerOpen(true);
              }}
              className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-700" />
              <span className="hidden sm:inline">
                {activeEvalRecord
                  ? `Score ${activeEvalRecord.evaluation.awardedMarks}/${activeEvalRecord.evaluation.totalMarks}`
                  : 'Report & Vault'}
              </span>
            </button>

            <button
              type="button"
              aria-label={isFullScreen ? 'Exit full screen' : 'Enter full screen'}
              onClick={() => setIsFullScreen((f) => !f)}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isFullScreen
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {isFullScreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Exit Full</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Full Screen</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* PINNED COLLAPSIBLE QUESTION STRIP */}
        <div
          data-testid="pinned-question-strip"
          className={`bg-white/95 backdrop-blur-xs px-4 sm:px-6 py-2.5 ${
            isFullScreen ? '' : 'rounded-xl border border-slate-200 shadow-xs'
          }`}
        >
          <div className="max-w-5xl mx-auto space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-mono font-bold text-slate-900">
                    {activeQuestion.questionRef || 'Q1'}
                  </span>
                  <span>·</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {activeQuestion.marks} Marks
                  </span>
                  <span className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline truncate">{activeQuestion.subjectName}</span>
                  {activePaper.questions.length > 1 && (
                    <>
                      <span>·</span>
                      <span className="font-mono tabular-nums">
                        Page {activeQuestionIdx + 1}/{activePaper.questions.length}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 truncate">
                  {activeQuestion.parentTitle || activeQuestion.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setQuestionPinnedCompact((c) => !c)}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {questionPinnedCompact ? (
                  <>
                    Expand <ChevronDown className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Compact <ChevronUp className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>

            {!questionPinnedCompact && (
              <div className="max-h-24 sm:max-h-40 overflow-y-auto pr-2 space-y-2 text-xs sm:text-[13px] leading-relaxed text-slate-700">
                {activeQuestion.commonScenario && (
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                    <button
                      type="button"
                      onClick={() => setShowCommonScenario((s) => !s)}
                      className="text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      Common Case Scenario ({activeQuestion.questionNo})
                      {showCommonScenario ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    {showCommonScenario && (
                      <p className="text-xs text-slate-700 whitespace-pre-line">
                        {activeQuestion.commonScenario}
                      </p>
                    )}
                  </div>
                )}
                <p className="whitespace-pre-line text-slate-800">{activeQuestion.prompt}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MAIN CLEAN ANSWER WORKSPACE */}
      <div
        className={`flex-1 w-full mx-auto space-y-3 ${
          isFullScreen ? 'max-w-5xl px-4 sm:px-6 py-4' : ''
        }`}
      >
        {/* Slim Mode Switcher (Canvas vs PDF vs Handwritten Images) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'typed', shortLabel: 'Canvas', fullLabel: 'Write & Draw Canvas', icon: PenLine },
                { id: 'pdf', shortLabel: 'PDF', fullLabel: 'Upload PDF', icon: FileUp },
                { id: 'images', shortLabel: 'Photos', fullLabel: 'Handwritten Photos', icon: ImageIcon },
              ] as const
            ).map(({ id, shortLabel, fullLabel, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setAnswerMode(id);
                  setAttachments([]);
                  setUploadError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  answerMode === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{shortLabel}</span>
                <span className="hidden sm:inline">{fullLabel}</span>
              </button>
            ))}
          </div>

          {/* Quick Sub-part Page Switcher Pills when multi-part paper is active */}
          {activePaper.questions.length > 1 && (
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              {activePaper.questions.map((q, idx) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => switchToQuestionIndex(idx)}
                  className={`px-2 py-1 text-[11px] font-mono font-semibold rounded transition-colors cursor-pointer shrink-0 ${
                    idx === activeQuestionIdx
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-400'
                  }`}
                >
                  {q.questionRef || `Q${idx + 1}`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Canvas OR File Upload Surface */}
        {answerMode === 'typed' ? (
          <DescriptiveCanvasEditor
            segments={activeSegments}
            onChange={handleSegmentsChange}
            onManualSave={handleManualSave}
            lastSavedLabel={lastSavedByQuestionId[activeQuestion.id] || null}
            editorRef={canvasEditorRef}
            isFullScreen={isFullScreen}
          />
        ) : (
          <div className="p-6 bg-white border border-slate-200 rounded-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {answerMode === 'pdf'
                    ? 'Upload Written Answer PDF (1 file, up to 7.5 MB)'
                    : `Upload Handwritten Page Photos (1–${MAX_IMAGES_PER_QUESTION} pages)`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Analyzed directly by CA Craft AI. Optional passkey encryption keeps saved copies
                  unreadable to everyone else, including admins.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept={answerMode === 'pdf' ? 'application/pdf,.pdf' : 'image/jpeg,image/png,image/webp'}
                multiple={answerMode === 'images'}
                onChange={(e) => void handleFileSelection(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                {answerMode === 'pdf' ? 'Select PDF' : 'Add Page Photos'}
              </button>
            </div>

            {uploadError && (
              <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                {uploadError}
              </p>
            )}

            {attachments.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="p-3 border border-slate-200 rounded-lg bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          alt={att.fileName}
                          className="w-10 h-10 object-cover rounded border border-slate-200 shrink-0"
                        />
                      ) : (
                        <FileText className="w-6 h-6 text-sky-700 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">{att.fileName}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {(att.sizeBytes / 1024).toFixed(0)} KB
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${att.fileName}`}
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600">
                Optional Note for Examiner (e.g. assumptions used)
              </span>
              <textarea
                rows={2}
                value={uploadNotes}
                onChange={(e) => setUploadNotes(e.target.value)}
                placeholder="Optional brief note..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
              />
            </label>
          </div>
        )}

        {/* Status / Error Banners */}
        {analysisError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
            {analysisError}
          </div>
        )}
        {vaultSaveBanner && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 inline-flex items-center gap-2 w-full">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{vaultSaveBanner}</span>
          </div>
        )}

        {/* Clean Bottom Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 pb-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSavingVault || !communityUser}
              onClick={handleRequestEncryptedSave}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 hover:border-emerald-500 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {isSavingVault ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-emerald-700" />
              )}
              Encrypt &amp; Save (Passkey)
            </button>
          </div>

          <button
            type="button"
            disabled={isAnalyzing || !communityUser}
            onClick={() => void handleRunAiAnalysis()}
            className="px-5 py-2.5 text-xs font-semibold bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white rounded-lg inline-flex items-center gap-2 shadow-xs cursor-pointer"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Evaluating with CA Craft AI...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Analyze with CA Craft AI
              </>
            )}
          </button>
        </div>
      </div>

      {/* ON-DEMAND FLOATING RESIZABLE NUMPAD CALCULATOR */}
      <FloatingCalculatorWidget
        isOpen={calcOpen}
        onClose={() => setCalcOpen(false)}
        savedVars={savedVars}
        onSaveVariable={(v) => setSavedVars((prev) => [v, ...prev])}
        onDeleteVariable={(id) => setSavedVars((prev) => prev.filter((v) => v.id !== id))}
        onInsertValue={(text) => canvasEditorRef.current?.insertValue(text)}
        onInsertScheduleTable={(rows) => canvasEditorRef.current?.insertMatrixTable(rows)}
      />

      {/* SLIDE-OVER CA CRAFT REPORT & ENCRYPTED VAULT DRAWER */}
      <DescriptiveVaultDrawer
        isOpen={drawerOpen}
        initialTab={drawerInitialTab}
        onClose={() => setDrawerOpen(false)}
        communityUser={communityUser}
        activeQuestion={activeQuestion}
        evaluation={activeEvalRecord?.evaluation || null}
        evaluatedAt={activeEvalRecord?.evaluatedAt || null}
        vaultEntries={vaultEntries}
        isLoadingVault={isLoadingVault}
        vaultPassphrase={vaultPassphrase}
        onUnlockPassphrase={setVaultPassphrase}
        onLockVault={() => setVaultPassphrase('')}
        onRefreshVault={refreshVaultEntries}
        onLoadDecryptedIntoStudio={handleLoadVaultPayload}
      />

      {/* QUICK PASSKEY PROMPT MODAL FOR ENCRYPT & SAVE */}
      {passkeyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-700" />
                Set Private Vault Passkey
              </h3>
              <button
                type="button"
                aria-label="Close passkey modal"
                onClick={() => setPasskeyModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your answer and any uploaded PDF/images are encrypted in your browser with AES-256-GCM
              using this passkey + your verified email before uploading to Firebase. Admins cannot
              read it.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validateVaultPassphrase(passkeyModalInput);
                if (err) {
                  setPasskeyModalError(err);
                  return;
                }
                setPasskeyModalOpen(false);
                void executeEncryptedVaultSave(passkeyModalInput);
              }}
              className="space-y-3"
            >
              <input
                type="password"
                autoFocus
                value={passkeyModalInput}
                onChange={(e) => setPasskeyModalInput(e.target.value)}
                placeholder="Enter a private passkey (min 8 characters)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-sky-500"
              />
              {passkeyModalError && <p className="text-xs text-rose-600">{passkeyModalError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasskeyModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Encrypt &amp; Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
