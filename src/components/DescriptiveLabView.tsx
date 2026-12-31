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
  Columns2,
  FileText,
  FileUp,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  Rows2,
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
  decryptVaultEntryAttachments,
  decryptVaultEntryPayload,
  listEncryptedVaultEntries,
  MAX_IMAGES_PER_QUESTION,
  prepareAnswerAttachments,
  saveSubmissionToEncryptedVault,
  updateVaultEntryEvaluation,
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
  buildMultiStandardDescriptiveTest,
  buildSelectedQuestionsDescriptiveTest,
  buildSingleQuestionTestPaper,
  clampStudioSplitPercent,
  computeDescriptiveTimerSeconds,
  extractDescriptiveTopics,
  formatTimerClock,
  getStudioSplitPresetPercent,
  searchDescriptiveSubParts,
  STANDARD_MINUTES_PER_MARK,
  type StudioSplitOrientation,
} from '../utils/descriptiveEngine';
import {
  buildQuestionStatusMap,
  countQuestionsByStatus,
  filterQuestionsByStatus,
  getInitialDescriptiveCalendarMonth,
  getQuestionStatusInfo,
  type DescriptiveStatusFilterSet,
  type QuestionVaultStatusInfo,
} from '../utils/descriptiveDashboard';
import {
  buildPreparedAttachmentsFromDecrypted,
  findCatalogQuestionById,
  findMatchingVaultEntryForQuestion,
} from '../utils/descriptiveVaultHydration';
import { formatIsoDateReadable } from '../utils/quizCalendar';
import {
  createWallClockTimer,
  pauseWallClockTimer,
  readWallClockTimer,
  resumeWallClockTimer,
  type WallClockTimerState,
} from '../utils/quizTimer';
import {
  DescriptiveCanvasEditor,
  type CanvasEditorHandle,
} from './DescriptiveCanvasEditor';
import {
  DescriptiveBatchModal,
  type SessionQuestionAttachmentState,
} from './DescriptiveBatchModal';
import { DescriptiveCalendarWidget } from './DescriptiveCalendarWidget';
import { DescriptiveHubQuestionRow } from './DescriptiveHubQuestionRow';
import { DescriptiveVaultDrawer } from './DescriptiveVaultDrawer';
import { FloatingCalculatorWidget } from './FloatingCalculatorWidget';
import { ResizableStudioSplit } from './ResizableStudioSplit';

interface DescriptiveLabViewProps {
  descriptiveTests: DescriptiveTestPaper[];
  defaultSubjectId?: SubjectId;
  communityUser: User | null;
  authReady: boolean;
  activeVaultKey: CryptoKey | null;
  onRequestUnlockVault: (onUnlocked?: (key: CryptoKey) => void) => void;
  onStudioActiveChange?: (isStudioActive: boolean) => void;
  onCalculatorOpenChange?: (isOpen: boolean) => void;
  onBatchModalOpenChange?: (isOpen: boolean) => void;
  activeTourStepId?: string | null;
  onStartStudioTour?: () => void;
  onStartCalculatorTour?: () => void;
  onStartBatchTour?: () => void;
}

type HubMode = 'date' | 'standard' | 'random' | 'custom';

export const DescriptiveLabView: React.FC<DescriptiveLabViewProps> = ({
  descriptiveTests,
  defaultSubjectId = 'fr',
  communityUser,
  authReady,
  activeVaultKey,
  onRequestUnlockVault,
  onStudioActiveChange,
  onCalculatorOpenChange,
  onBatchModalOpenChange,
  activeTourStepId = null,
  onStartStudioTour,
  onStartCalculatorTour,
  onStartBatchTour,
}) => {
  // Hub Discovery State (Pop-Quiz-style Calendar + Chapter/Standard + Random + Status Filters)
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(defaultSubjectId);
  const [hubMode, setHubMode] = useState<HubMode>('date');
  const [searchQuery, setSearchQuery] = useState('');
  const [randomCount, setRandomCount] = useState<number>(3);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [dateStatusFilters, setDateStatusFilters] = useState<DescriptiveStatusFilterSet>({
    unanswered: true,
    saved_pending: true,
    evaluated: true,
  });
  const [chapterStatusFilters, setChapterStatusFilters] = useState<DescriptiveStatusFilterSet>({
    unanswered: true,
    saved_pending: true,
    evaluated: false,
  });
  const [randomStatusFilters, setRandomStatusFilters] = useState<DescriptiveStatusFilterSet>({
    unanswered: true,
    saved_pending: false,
    evaluated: false,
  });
  const [hubActionBusy, setHubActionBusy] = useState<string | null>(null);
  const [hubActionError, setHubActionError] = useState<string | null>(null);

  // Custom Question State
  const [customTitle, setCustomTitle] = useState('');
  const [customMarks, setCustomMarks] = useState(8);
  const [customPrompt, setCustomPrompt] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  // Active Exam Studio State
  const [activePaper, setActivePaper] = useState<DescriptiveTestPaper | null>(null);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [showCommonScenario, setShowCommonScenario] = useState(true);
  const [splitOrientation, setSplitOrientation] = useState<StudioSplitOrientation>(() => {
    try {
      const saved = localStorage.getItem('ca_desc_studio_orientation_v1');
      return saved === 'horizontal' ? 'horizontal' : 'vertical';
    } catch {
      return 'vertical';
    }
  });
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem('ca_desc_studio_split_v1'));
      return Number.isFinite(raw) && raw > 0 ? clampStudioSplitPercent(raw) : 38;
    } catch {
      return 38;
    }
  });

  // Per-question pages & attachments map (preserved when switching Q1 -> Q2 -> Q3 in a paper)
  const [pagesByQuestionId, setPagesByQuestionId] = useState<Record<string, SheetSegment[]>>({});
  const [lastSavedByQuestionId, setLastSavedByQuestionId] = useState<Record<string, string>>({});
  const [attachmentsByQuestionId, setAttachmentsByQuestionId] = useState<
    Record<string, SessionQuestionAttachmentState>
  >({});
  const [answerMode, setAnswerMode] = useState<DescriptiveAnswerMode>('typed');
  const [attachments, setAttachments] = useState<PreparedAnswerAttachment[]>([]);
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Exam Timer State (wall-clock anchored so it stays accurate across screensaver/sleep)
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(0);
  const [timerInitialSeconds, setTimerInitialSeconds] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [editingTimerMins, setEditingTimerMins] = useState(false);
  const [customTimerMinsInput, setCustomTimerMinsInput] = useState('');
  const timerStateRef = useRef<WallClockTimerState>(createWallClockTimer(0, { running: false }));

  // Floating Calculator & Saved Variables (persisted across sub-parts in studio)
  const [calcOpen, setCalcOpen] = useState(false);
  const [savedVars, setSavedVars] = useState<SavedCalculationVariable[]>([]);

  // AI Evaluation & Encrypted Vault State
  const [evaluationsByQuestionId, setEvaluationsByQuestionId] = useState<
    Record<string, { evaluation: DescriptiveEvaluation; evaluatedAt: string }>
  >({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [fallbackModelBanner, setFallbackModelBanner] = useState<string | null>(null);

  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchModalInitialTab, setBatchModalInitialTab] = useState<'combined' | 'questionwise'>(
    'combined',
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'report' | 'vault'>('report');
  const [vaultEntries, setVaultEntries] = useState<EncryptedVaultEntryMeta[]>([]);
  const [decryptedVaultPayloadsById, setDecryptedVaultPayloadsById] = useState<
    Record<string, DecryptedVaultPayload>
  >({});
  const decryptedEntryStampRef = useRef<Record<string, number>>({});
  const [isLoadingVault, setIsLoadingVault] = useState(false);
  const [isSavingVault, setIsSavingVault] = useState(false);
  const [vaultSaveBanner, setVaultSaveBanner] = useState<string | null>(null);
  const [isRestoringVaultFiles, setIsRestoringVaultFiles] = useState(false);
  const [restoredVaultNotice, setRestoredVaultNotice] = useState<string | null>(null);

  const canvasEditorRef = useRef<CanvasEditorHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hydratedVaultKeyRef = useRef<string | null>(null);
  const skipAutoRestoreQuestionIdRef = useRef<string | null>(null);
  const manuallyClearedVaultQuestionsRef = useRef<Set<string>>(new Set());

  const subjectTests = useMemo(
    () =>
      descriptiveTests
        .filter((t) => t.subjectId === selectedSubjectId)
        .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)),
    [descriptiveTests, selectedSubjectId],
  );

  const subjectTopics = useMemo(() => extractDescriptiveTopics(subjectTests), [subjectTests]);

  const initialCalMonth = useMemo(
    () => getInitialDescriptiveCalendarMonth(subjectTests),
    [subjectTests],
  );
  const [calMonth, setCalMonth] = useState(initialCalMonth);
  const [selectedDate, setSelectedDate] = useState<string>(
    subjectTests[0]?.publishedDate || new Date().toISOString().slice(0, 10),
  );

  // Sync calendar anchor date whenever user switches subjects or new Drive tests load
  useEffect(() => {
    const nextMonth = getInitialDescriptiveCalendarMonth(subjectTests);
    setCalMonth(nextMonth);
    setSelectedDate(subjectTests[0]?.publishedDate || new Date().toISOString().slice(0, 10));
    setSelectedTopics([]);
    setSelectedQuestionIds([]);
    setHubActionError(null);
  }, [selectedSubjectId, subjectTests]);

  const questionStatusMap = useMemo(
    () => buildQuestionStatusMap(vaultEntries, decryptedVaultPayloadsById),
    [vaultEntries, decryptedVaultPayloadsById],
  );

  const allSubjectQuestions = useMemo(
    () => subjectTests.flatMap((t) => t.questions),
    [subjectTests],
  );

  const subjectStatusCounts = useMemo(
    () => countQuestionsByStatus(allSubjectQuestions, questionStatusMap),
    [allSubjectQuestions, questionStatusMap],
  );

  const subjectCountBySubject = useMemo(() => {
    const counts: Record<SubjectId, { testCount: number; questionCount: number }> = {
      fr: { testCount: 0, questionCount: 0 },
      afm: { testCount: 0, questionCount: 0 },
      audit: { testCount: 0, questionCount: 0 },
      dt: { testCount: 0, questionCount: 0 },
      idt: { testCount: 0, questionCount: 0 },
    };
    for (const t of descriptiveTests) {
      counts[t.subjectId].testCount += 1;
      counts[t.subjectId].questionCount += t.questions.length;
    }
    return counts;
  }, [descriptiveTests]);

  const selectedDateTests = useMemo(
    () => subjectTests.filter((t) => t.publishedDate === selectedDate),
    [subjectTests, selectedDate],
  );

  const searchedSubParts = useMemo(
    () => searchDescriptiveSubParts(subjectTests, searchQuery),
    [subjectTests, searchQuery],
  );

  const selectedTopicsPaper = useMemo(
    () => buildMultiStandardDescriptiveTest(subjectTests, selectedTopics, selectedSubjectId),
    [subjectTests, selectedTopics, selectedSubjectId],
  );

  const filteredSelectedTopicsQuestions = useMemo(() => {
    if (!selectedTopicsPaper) return [];
    return filterQuestionsByStatus(
      selectedTopicsPaper.questions,
      questionStatusMap,
      chapterStatusFilters,
    );
  }, [selectedTopicsPaper, questionStatusMap, chapterStatusFilters]);

  const selectedQuestionsPaper = useMemo(
    () => buildSelectedQuestionsDescriptiveTest(subjectTests, selectedQuestionIds, selectedSubjectId),
    [subjectTests, selectedQuestionIds, selectedSubjectId],
  );

  const handleSplitPercentChange = useCallback((nextPercent: number) => {
    const clamped = clampStudioSplitPercent(nextPercent);
    setSplitPercent(clamped);
    try {
      localStorage.setItem('ca_desc_studio_split_v1', String(clamped));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleToggleSplitOrientation = useCallback(() => {
    setSplitOrientation((prev) => {
      const next: StudioSplitOrientation = prev === 'vertical' ? 'horizontal' : 'vertical';
      try {
        localStorage.setItem('ca_desc_studio_orientation_v1', next);
      } catch {
        // Ignore storage quota errors
      }
      setSplitPercent((cur) =>
        cur >= 88 ? cur : getStudioSplitPresetPercent('balanced', next),
      );
      return next;
    });
  }, []);

  const toggleTopicSelection = useCallback((topic: string) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic],
    );
  }, []);

  const toggleQuestionSelection = useCallback((questionId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  }, []);

  const toggleBulkQuestionSelection = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSelectedQuestionIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected = ids.every((id) => prevSet.has(id));
      if (allSelected) {
        const removeSet = new Set(ids);
        return prev.filter((id) => !removeSet.has(id));
      }
      const merged = new Set(prev);
      for (const id of ids) merged.add(id);
      return Array.from(merged);
    });
  }, []);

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
    } else if (authReady && !communityUser) {
      setVaultEntries([]);
      setDecryptedVaultPayloadsById({});
      decryptedEntryStampRef.current = {};
    }
  }, [authReady, communityUser, refreshVaultEntries]);

  // Lightweight background metadata-only decryption so every question across Calendar,
  // Chapter/Standard, and Random Mix instantly shows Evaluated vs Saved (Pending AI) vs Unanswered
  // without downloading binary PDF chunks or breaking zero-knowledge encryption.
  useEffect(() => {
    if (!communityUser || !activeVaultKey || vaultEntries.length === 0) return;
    let cancelled = false;

    const toDecrypt = vaultEntries.filter((entry) => {
      if (entry.encryptionAlgo !== 'AES-256-GCM-WRAPPED') return false;
      const stamp = entry.updatedAtMs || entry.createdAtMs;
      return decryptedEntryStampRef.current[entry.id] !== stamp;
    });
    if (toDecrypt.length === 0) return;

    void (async () => {
      const updates: Record<string, DecryptedVaultPayload> = {};
      for (const entry of toDecrypt) {
        if (cancelled) break;
        const stamp = entry.updatedAtMs || entry.createdAtMs;
        try {
          const payload = await decryptVaultEntryPayload({
            entry,
            user: communityUser,
            vaultKey: activeVaultKey,
          });
          updates[entry.id] = payload;
          decryptedEntryStampRef.current[entry.id] = stamp;
        } catch {
          // Mark attempted for this timestamp so we don't spin on entries encrypted with an older reset key
          decryptedEntryStampRef.current[entry.id] = stamp;
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        setDecryptedVaultPayloadsById((prev) => ({ ...prev, ...updates }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [communityUser, activeVaultKey, vaultEntries]);

  // Wall-clock synced Countdown Timer Effect (accurate across background tabs, screensaver, and sleep)
  useEffect(() => {
    const syncTimer = () => {
      const reading = readWallClockTimer(timerStateRef.current);
      setTimerSecondsLeft((prev) =>
        prev === reading.remainingSeconds ? prev : reading.remainingSeconds,
      );
      if (reading.expired && timerStateRef.current.startedAtMs !== null) {
        timerStateRef.current = pauseWallClockTimer(timerStateRef.current);
        setTimerRunning(false);
      }
    };

    if (!timerRunning || !activePaper) {
      timerStateRef.current = pauseWallClockTimer(timerStateRef.current);
      return;
    }

    timerStateRef.current = resumeWallClockTimer(timerStateRef.current);
    syncTimer();

    const id = window.setInterval(syncTimer, 250);
    document.addEventListener('visibilitychange', syncTimer);
    window.addEventListener('focus', syncTimer);
    window.addEventListener('pageshow', syncTimer);

    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', syncTimer);
      window.removeEventListener('focus', syncTimer);
      window.removeEventListener('pageshow', syncTimer);
    };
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

  const matchingSavedFileVaultEntry = useMemo(() => {
    if (!activeQuestion) return null;
    const match = findMatchingVaultEntryForQuestion(
      vaultEntries,
      activeQuestion.id,
      answerMode === 'images' ? 'images' : 'pdf',
    );
    return match && match.chunkCount > 0 ? match : null;
  }, [activeQuestion, vaultEntries, answerMode]);

  const decryptSavedVaultEntryForQuestion = useCallback(
    async (entry: EncryptedVaultEntryMeta, vaultKeyToUse: CryptoKey) => {
      if (!communityUser) {
        throw new Error('Please sign in to load your saved files from the encrypted vault.');
      }
      const payload = await decryptVaultEntryPayload({
        entry,
        user: communityUser,
        vaultKey: vaultKeyToUse,
      });
      const decryptedFiles = await decryptVaultEntryAttachments({
        entry,
        payload,
        user: communityUser,
        vaultKey: vaultKeyToUse,
      });
      const preparedAttachments = buildPreparedAttachmentsFromDecrypted(decryptedFiles, entry.id, {
        savedAtIso: payload.savedAt,
        createObjectUrl: (blob) => URL.createObjectURL(blob),
      });
      return { payload, preparedAttachments };
    },
    [communityUser],
  );

  // Automatically hydrate a saved PDF/image answer from the user's unlocked vault when opening a question later
  useEffect(() => {
    if (!activeQuestion || !communityUser || !activeVaultKey || !matchingSavedFileVaultEntry) {
      return;
    }
    if (matchingSavedFileVaultEntry.encryptionAlgo !== 'AES-256-GCM-WRAPPED') return;
    if (attachments.length > 0) return;
    if (manuallyClearedVaultQuestionsRef.current.has(activeQuestion.id)) return;
    if (skipAutoRestoreQuestionIdRef.current === activeQuestion.id) return;

    const hydrationKey = `${activeQuestion.id}::${matchingSavedFileVaultEntry.id}`;
    if (hydratedVaultKeyRef.current === hydrationKey) return;

    let cancelled = false;
    setIsRestoringVaultFiles(true);

    void (async () => {
      try {
        const { payload, preparedAttachments } = await decryptSavedVaultEntryForQuestion(
          matchingSavedFileVaultEntry,
          activeVaultKey,
        );
        if (cancelled || preparedAttachments.length === 0) return;

        hydratedVaultKeyRef.current = hydrationKey;
        const restoredMode: DescriptiveAnswerMode = payload.mode === 'images' ? 'images' : 'pdf';
        const restoredNotes = payload.typedAnswer && !uploadNotes.trim() ? payload.typedAnswer : uploadNotes;
        setAttachments(preparedAttachments);
        setAttachmentsByQuestionId((prev) => ({
          ...prev,
          [activeQuestion.id]: {
            mode: restoredMode,
            attachments: preparedAttachments,
            notes: restoredNotes,
          },
        }));
        setUploadError(null);

        const currentCanvasText = serializeAnswerPageToMarkdown(
          pagesByQuestionId[activeQuestion.id] || [],
        ).trim();
        if (currentCanvasText.length === 0 || answerMode !== 'typed') {
          setAnswerMode(restoredMode);
        }
        if (payload.typedAnswer && !uploadNotes.trim()) {
          setUploadNotes(payload.typedAnswer);
        }
        if (payload.evaluation) {
          setEvaluationsByQuestionId((prev) =>
            prev[activeQuestion.id]
              ? prev
              : {
                  ...prev,
                  [activeQuestion.id]: {
                    evaluation: payload.evaluation!,
                    evaluatedAt: payload.savedAt,
                  },
                },
          );
        }
        setRestoredVaultNotice(
          `Loaded your saved ${payload.mode === 'pdf' ? 'PDF' : 'handwritten photos'} from Private Vault — ready for AI analysis without re-uploading.`,
        );
      } catch {
        // Silently ignore if saved under an older/reset vault key; user can still upload or open from Vault drawer
      } finally {
        if (!cancelled) {
          setIsRestoringVaultFiles(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeQuestion,
    communityUser,
    activeVaultKey,
    matchingSavedFileVaultEntry,
    attachments.length,
    answerMode,
    pagesByQuestionId,
    uploadNotes,
    decryptSavedVaultEntryForQuestion,
  ]);

  const startExamPaper = useCallback(
    (
      paper: DescriptiveTestPaper,
      startIdx = 0,
      isFullTest = true,
      initialOverride?: {
        mode?: DescriptiveAnswerMode;
        attachments?: PreparedAnswerAttachment[];
        uploadNotes?: string;
        vaultNotice?: string | null;
        skipAutoRestore?: boolean;
      },
    ) => {
      const safeIdx = Math.min(Math.max(0, startIdx), paper.questions.length - 1);
      const firstQ = paper.questions[safeIdx];
      const nextMode = initialOverride?.mode ?? 'typed';
      const nextAttachments = initialOverride?.attachments ?? [];
      const nextNotes = initialOverride?.uploadNotes ?? '';

      setActivePaper(paper);
      setActiveQuestionIdx(safeIdx);
      setAnswerMode(nextMode);
      setAttachments(nextAttachments);
      setUploadNotes(nextNotes);
      setAttachmentsByQuestionId(
        firstQ && nextAttachments.length > 0
          ? { [firstQ.id]: { mode: nextMode, attachments: nextAttachments, notes: nextNotes } }
          : {},
      );
      setUploadError(null);
      setAnalysisError(null);
      setFallbackModelBanner(null);
      setVaultSaveBanner(null);
      setRestoredVaultNotice(initialOverride?.vaultNotice ?? null);

      if (!initialOverride?.skipAutoRestore) {
        hydratedVaultKeyRef.current = null;
        skipAutoRestoreQuestionIdRef.current = null;
        if (firstQ) {
          manuallyClearedVaultQuestionsRef.current.delete(firstQ.id);
        }
      }

      if (firstQ) {
        ensureQuestionPageLoaded(firstQ.id);
      }

      const secs = computeDescriptiveTimerSeconds({
        selectedMarks: isFullTest ? paper.totalMarks : firstQ?.marks || paper.totalMarks,
        testTimeMinutes: isFullTest ? paper.timeAllowedMinutes : null,
        isFullTest,
      });
      timerStateRef.current = createWallClockTimer(secs, { running: true });
      setTimerInitialSeconds(secs);
      setTimerSecondsLeft(secs);
      setTimerRunning(true);
    },
    [ensureQuestionPageLoaded],
  );

  // Switch between Question / Sub-part -> immediately autosave current page & preserve session attachments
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
        setAttachmentsByQuestionId((prev) => {
          if (attachments.length === 0 && !uploadNotes.trim()) {
            const copy = { ...prev };
            delete copy[activeQuestion.id];
            return copy;
          }
          return {
            ...prev,
            [activeQuestion.id]: {
              mode: answerMode,
              attachments,
              notes: uploadNotes,
            },
          };
        });
      }

      const nextQ = activePaper.questions[nextIdx];
      ensureQuestionPageLoaded(nextQ.id);
      hydratedVaultKeyRef.current = null;
      skipAutoRestoreQuestionIdRef.current = null;
      manuallyClearedVaultQuestionsRef.current.delete(nextQ.id);

      const savedSessionForNext = attachmentsByQuestionId[nextQ.id];
      setActiveQuestionIdx(nextIdx);
      if (savedSessionForNext && savedSessionForNext.attachments.length > 0) {
        setAttachments(savedSessionForNext.attachments);
        setUploadNotes(savedSessionForNext.notes);
        if (savedSessionForNext.mode !== 'typed') {
          setAnswerMode(savedSessionForNext.mode);
        }
      } else {
        setAttachments([]);
        setUploadNotes(savedSessionForNext?.notes || '');
      }
      setUploadError(null);
      setAnalysisError(null);
      setFallbackModelBanner(null);
      setVaultSaveBanner(null);
      setRestoredVaultNotice(null);
    },
    [
      activePaper,
      activeQuestion,
      pagesByQuestionId,
      attachments,
      uploadNotes,
      answerMode,
      attachmentsByQuestionId,
      ensureQuestionPageLoaded,
    ],
  );

  const handleSwitchAnswerMode = useCallback(
    (nextMode: DescriptiveAnswerMode) => {
      setUploadError(null);
      setAnswerMode((prevMode) => {
        // Clear attachments only when switching between incompatible file modes (PDF <-> Photos)
        if (
          (prevMode === 'pdf' && nextMode === 'images') ||
          (prevMode === 'images' && nextMode === 'pdf')
        ) {
          setAttachments([]);
          setRestoredVaultNotice(null);
        }
        return nextMode;
      });
    },
    [],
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
    setRestoredVaultNotice(null);
    if (activeQuestion) {
      manuallyClearedVaultQuestionsRef.current.delete(activeQuestion.id);
    }
    try {
      const prepared = await prepareAnswerAttachments(targetMode, Array.from(files));
      const nextList =
        targetMode === 'pdf'
          ? prepared
          : [...attachments, ...prepared].slice(0, MAX_IMAGES_PER_QUESTION);
      setAttachments(nextList);
      if (activeQuestion) {
        setAttachmentsByQuestionId((prev) => ({
          ...prev,
          [activeQuestion.id]: {
            mode: targetMode,
            attachments: nextList,
            notes: uploadNotes,
          },
        }));
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not prepare selected files.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleManualLoadSavedVaultFile = async (overrideKey?: CryptoKey) => {
    if (!activeQuestion || !matchingSavedFileVaultEntry) return;
    const keyToUse = overrideKey || activeVaultKey;
    if (!keyToUse) {
      onRequestUnlockVault((unlockedKey) => {
        void handleManualLoadSavedVaultFile(unlockedKey);
      });
      return;
    }

    setIsRestoringVaultFiles(true);
    setUploadError(null);
    setAnalysisError(null);
    try {
      const { payload, preparedAttachments } = await decryptSavedVaultEntryForQuestion(
        matchingSavedFileVaultEntry,
        keyToUse,
      );
      if (preparedAttachments.length === 0) {
        setUploadError('No saved PDF or photo attachments were found in that vault entry.');
        return;
      }
      manuallyClearedVaultQuestionsRef.current.delete(activeQuestion.id);
      hydratedVaultKeyRef.current = `${activeQuestion.id}::${matchingSavedFileVaultEntry.id}`;
      setAnswerMode(payload.mode === 'images' ? 'images' : 'pdf');
      setAttachments(preparedAttachments);
      if (payload.typedAnswer && !uploadNotes.trim()) {
        setUploadNotes(payload.typedAnswer);
      }
      setRestoredVaultNotice(
        `Loaded your saved ${payload.mode === 'pdf' ? 'PDF' : 'handwritten photos'} from Private Vault — ready for AI analysis.`,
      );
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Could not decrypt the saved file from Private Vault.',
      );
    } finally {
      setIsRestoringVaultFiles(false);
    }
  };

  const runAnalysisWithResolvedInputs = async (params: {
    question: DescriptiveQuestion;
    mode: DescriptiveAnswerMode;
    typedMd: string;
    resolvedAttachments: PreparedAnswerAttachment[];
  }) => {
    if (!communityUser) return;
    setAnalysisError(null);
    setFallbackModelBanner(null);
    setIsAnalyzing(true);
    try {
      const res = await analyzeDescriptiveAnswerWithGemini({
        user: communityUser,
        question: params.question,
        mode: params.mode,
        typedAnswer: params.typedMd,
        attachments: params.resolvedAttachments,
      });
      setEvaluationsByQuestionId((prev) => ({
        ...prev,
        [params.question.id]: { evaluation: res.evaluation, evaluatedAt: res.evaluatedAt },
      }));
      if (res.usedFallbackModel) {
        setFallbackModelBanner(
          'Primary Flash quota was temporarily busy, so this report was automatically completed using Gemini Flash-Lite fallback.',
        );
      }
      setDrawerInitialTab('report');
      setDrawerOpen(true);

      // Automatically sync the new AI evaluation back to any existing unlocked Private Vault entry
      // for this question WITHOUT duplicating encrypted PDF/image binary chunks.
      if (activeVaultKey) {
        const sourceId = params.resolvedAttachments[0]?.sourceVaultEntryId;
        const targetEntry =
          (sourceId ? vaultEntries.find((e) => e.id === sourceId) : null) ||
          findMatchingVaultEntryForQuestion(vaultEntries, params.question.id, params.mode);

        if (targetEntry && targetEntry.encryptionAlgo === 'AES-256-GCM-WRAPPED') {
          try {
            await updateVaultEntryEvaluation({
              entry: targetEntry,
              user: communityUser,
              vaultKey: activeVaultKey,
              evaluation: res.evaluation,
              evaluatedAt: res.evaluatedAt,
            });
            setVaultSaveBanner(
              'AI evaluation report automatically synced to your Private Vault entry.',
            );
            void refreshVaultEntries();
          } catch {
            // Non-blocking: evaluation is already displayed in the drawer
          }
        }
      }
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Could not run CA Craft AI analysis right now.',
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const runAnalysisUsingSavedVaultEntry = async (
    entry: EncryptedVaultEntryMeta,
    vaultKeyToUse: CryptoKey,
  ) => {
    if (!activeQuestion) return;
    setIsRestoringVaultFiles(true);
    setAnalysisError(null);
    try {
      const { payload, preparedAttachments } = await decryptSavedVaultEntryForQuestion(
        entry,
        vaultKeyToUse,
      );
      if (preparedAttachments.length === 0) {
        setAnalysisError('Saved vault entry had no attached PDF or photos. Please attach a file.');
        return;
      }
      const nextMode: DescriptiveAnswerMode = payload.mode === 'images' ? 'images' : 'pdf';
      const nextNotes = uploadNotes.trim() || payload.typedAnswer?.trim() || '';
      hydratedVaultKeyRef.current = `${activeQuestion.id}::${entry.id}`;
      manuallyClearedVaultQuestionsRef.current.delete(activeQuestion.id);
      setAnswerMode(nextMode);
      setAttachments(preparedAttachments);
      if (nextNotes && !uploadNotes.trim()) setUploadNotes(nextNotes);
      setRestoredVaultNotice(
        `Using your saved ${nextMode === 'pdf' ? 'PDF' : 'handwritten photos'} from Private Vault for AI analysis.`,
      );
      setIsRestoringVaultFiles(false);

      await runAnalysisWithResolvedInputs({
        question: activeQuestion,
        mode: nextMode,
        typedMd: nextNotes,
        resolvedAttachments: preparedAttachments,
      });
    } catch (err) {
      setIsRestoringVaultFiles(false);
      setAnalysisError(
        err instanceof Error
          ? err.message
          : 'Could not decrypt your saved PDF from the Private Vault.',
      );
    }
  };

  const handleRunAiAnalysis = async () => {
    if (!activeQuestion || !communityUser) return;
    setAnalysisError(null);

    const typedMd =
      answerMode === 'typed'
        ? serializeAnswerPageToMarkdown(activeSegments)
        : uploadNotes.trim();

    const needsSavedFileFallback =
      (answerMode !== 'typed' && attachments.length === 0) ||
      (answerMode === 'typed' && typedMd.length < 25 && Boolean(matchingSavedFileVaultEntry));

    if (needsSavedFileFallback) {
      if (
        matchingSavedFileVaultEntry &&
        matchingSavedFileVaultEntry.encryptionAlgo === 'AES-256-GCM-WRAPPED'
      ) {
        if (activeVaultKey) {
          await runAnalysisUsingSavedVaultEntry(matchingSavedFileVaultEntry, activeVaultKey);
        } else {
          onRequestUnlockVault((unlockedKey) => {
            void runAnalysisUsingSavedVaultEntry(matchingSavedFileVaultEntry, unlockedKey);
          });
        }
        return;
      }

      if (answerMode === 'typed') {
        setAnalysisError('Write at least 25 characters on the answer sheet before analyzing.');
      } else {
        setAnalysisError(
          answerMode === 'pdf'
            ? 'Attach your answer PDF first.'
            : 'Attach 1 to 6 handwritten answer page photos first.',
        );
      }
      return;
    }

    await runAnalysisWithResolvedInputs({
      question: activeQuestion,
      mode: answerMode,
      typedMd,
      resolvedAttachments: attachments,
    });
  };

  const executeEncryptedVaultSave = async (vaultKeyToUse: CryptoKey) => {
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
        vaultKey: vaultKeyToUse,
        question: activeQuestion,
        mode: answerMode,
        typedAnswer: typedMd,
        canvasBlocks: answerMode === 'typed' ? activeSegments : undefined,
        savedVariables: savedVars,
        evaluation: activeEvalRecord?.evaluation,
        attachments: answerMode === 'typed' ? [] : attachments,
      });
      setVaultSaveBanner('Automatically encrypted with your account key and saved privately to Firebase.');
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
    if (activeVaultKey) {
      void executeEncryptedVaultSave(activeVaultKey);
    } else {
      onRequestUnlockVault((unlockedKey) => {
        void executeEncryptedVaultSave(unlockedKey);
      });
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

  const buildQuestionFromVaultPayload = useCallback(
    (payload: DecryptedVaultPayload): DescriptiveQuestion => {
      const catalogMatch = findCatalogQuestionById(descriptiveTests, payload.questionId);
      if (catalogMatch) return catalogMatch;

      const subj = SUBJECT_MAP[payload.subjectId] || SUBJECT_MAP.fr;
      return {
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
    },
    [descriptiveTests],
  );

  const handleLoadVaultPayload = (
    payload: DecryptedVaultPayload,
    restoredAttachments: PreparedAnswerAttachment[],
    entry: EncryptedVaultEntryMeta,
  ) => {
    const restoredQ = buildQuestionFromVaultPayload(payload);
    if (payload.mode === 'typed') {
      const hydratedSegs = hydrateSegmentsFromVaultPayload(payload.canvasBlocks, payload.typedAnswer);
      setPagesByQuestionId((prev) => ({ ...prev, [restoredQ.id]: hydratedSegs }));
    }
    if (payload.savedVariables) setSavedVars(payload.savedVariables);
    if (payload.evaluation) {
      setEvaluationsByQuestionId((prev) => ({
        ...prev,
        [restoredQ.id]: { evaluation: payload.evaluation!, evaluatedAt: payload.savedAt },
      }));
    }

    manuallyClearedVaultQuestionsRef.current.delete(restoredQ.id);
    hydratedVaultKeyRef.current = `${restoredQ.id}::${entry.id}`;
    skipAutoRestoreQuestionIdRef.current = restoredQ.id;

    const restoredMode: DescriptiveAnswerMode =
      payload.mode === 'pdf' || payload.mode === 'images' ? payload.mode : 'typed';
    const restoredNotes = restoredMode === 'typed' ? '' : payload.typedAnswer?.trim() || '';
    const notice =
      restoredAttachments.length > 0
        ? `Loaded saved ${restoredMode === 'pdf' ? 'PDF' : 'handwritten photos'} from Private Vault — ready for AI analysis.`
        : null;

    startExamPaper(buildSingleQuestionTestPaper(restoredQ), 0, false, {
      mode: restoredMode,
      attachments: restoredAttachments,
      uploadNotes: restoredNotes,
      vaultNotice: notice,
      skipAutoRestore: true,
    });

    return { restoredQ, restoredMode, restoredNotes };
  };

  const handleAnalyzeVaultPayload = (
    payload: DecryptedVaultPayload,
    restoredAttachments: PreparedAnswerAttachment[],
    entry: EncryptedVaultEntryMeta,
  ) => {
    const { restoredQ, restoredMode, restoredNotes } = handleLoadVaultPayload(
      payload,
      restoredAttachments,
      entry,
    );

    const typedMd =
      restoredMode === 'typed'
        ? serializeAnswerPageToMarkdown(
            hydrateSegmentsFromVaultPayload(payload.canvasBlocks, payload.typedAnswer),
          )
        : restoredNotes;

    if (restoredMode !== 'typed' && restoredAttachments.length === 0) {
      setAnalysisError(
        restoredMode === 'pdf'
          ? 'No saved PDF was found in this vault entry. Please select a PDF file.'
          : 'No saved page photos were found in this vault entry. Please select images.',
      );
      return;
    }

    if (restoredMode === 'typed' && typedMd.length < 25) {
      setAnalysisError('This saved typed answer has fewer than 25 characters to evaluate.');
      return;
    }

    void runAnalysisWithResolvedInputs({
      question: restoredQ,
      mode: restoredMode,
      typedMd,
      resolvedAttachments: restoredAttachments,
    });
  };

  const handlePracticeFreshQuestion = useCallback(
    (q: DescriptiveQuestion) => {
      manuallyClearedVaultQuestionsRef.current.add(q.id);
      skipAutoRestoreQuestionIdRef.current = q.id;
      startExamPaper(buildSingleQuestionTestPaper(q), 0, false, {
        mode: 'typed',
        attachments: [],
        uploadNotes: '',
        vaultNotice: null,
        skipAutoRestore: true,
      });
    },
    [startExamPaper],
  );

  const handleOpenSavedQuestionFromHub = useCallback(
    async (
      q: DescriptiveQuestion,
      statusInfo: QuestionVaultStatusInfo,
      openReportTab: boolean,
      overrideKey?: CryptoKey,
    ) => {
      if (!statusInfo.entry || !communityUser) {
        handlePracticeFreshQuestion(q);
        return;
      }
      const entry = statusInfo.entry;
      if (entry.encryptionAlgo !== 'AES-256-GCM-WRAPPED') {
        setDrawerInitialTab('vault');
        setDrawerOpen(true);
        return;
      }

      const keyToUse = overrideKey || activeVaultKey;
      if (!keyToUse) {
        onRequestUnlockVault((unlockedKey) => {
          void handleOpenSavedQuestionFromHub(q, statusInfo, openReportTab, unlockedKey);
        });
        return;
      }

      setHubActionBusy(q.id);
      setHubActionError(null);
      try {
        const { payload, preparedAttachments } = await decryptSavedVaultEntryForQuestion(
          entry,
          keyToUse,
        );
        handleLoadVaultPayload(payload, preparedAttachments, entry);
        if (openReportTab && payload.evaluation) {
          setDrawerInitialTab('report');
          setDrawerOpen(true);
        }
      } catch (err) {
        setHubActionError(
          err instanceof Error ? err.message : 'Could not open saved answer from Private Vault.',
        );
      } finally {
        setHubActionBusy(null);
      }
    },
    [
      communityUser,
      activeVaultKey,
      onRequestUnlockVault,
      decryptSavedVaultEntryForQuestion,
      handlePracticeFreshQuestion,
    ],
  );

  const handleAnalyzeSavedQuestionFromHub = useCallback(
    async (
      q: DescriptiveQuestion,
      statusInfo: QuestionVaultStatusInfo,
      overrideKey?: CryptoKey,
    ) => {
      if (!statusInfo.entry || !communityUser) {
        handlePracticeFreshQuestion(q);
        return;
      }
      const entry = statusInfo.entry;
      if (entry.encryptionAlgo !== 'AES-256-GCM-WRAPPED') {
        setDrawerInitialTab('vault');
        setDrawerOpen(true);
        return;
      }

      const keyToUse = overrideKey || activeVaultKey;
      if (!keyToUse) {
        onRequestUnlockVault((unlockedKey) => {
          void handleAnalyzeSavedQuestionFromHub(q, statusInfo, unlockedKey);
        });
        return;
      }

      setHubActionBusy(q.id);
      setHubActionError(null);
      try {
        const { payload, preparedAttachments } = await decryptSavedVaultEntryForQuestion(
          entry,
          keyToUse,
        );
        handleAnalyzeVaultPayload(payload, preparedAttachments, entry);
      } catch (err) {
        setHubActionError(
          err instanceof Error ? err.message : 'Could not load saved answer for AI evaluation.',
        );
      } finally {
        setHubActionBusy(null);
      }
    },
    [
      communityUser,
      activeVaultKey,
      onRequestUnlockVault,
      decryptSavedVaultEntryForQuestion,
      handlePracticeFreshQuestion,
    ],
  );

  const handleOpenBatchForQuestions = useCallback(
    (questions: DescriptiveQuestion[], initialTab: 'combined' | 'questionwise' = 'questionwise') => {
      if (questions.length === 0) return;
      if (questions.length === 1) {
        const q = questions[0];
        const info = getQuestionStatusInfo(q.id, questionStatusMap);
        if (info.status === 'saved_pending') {
          void handleAnalyzeSavedQuestionFromHub(q, info);
        } else {
          handlePracticeFreshQuestion(q);
        }
        return;
      }
      const paper = buildSelectedQuestionsDescriptiveTest(
        subjectTests,
        questions.map((q) => q.id),
        selectedSubjectId,
      );
      if (!paper) return;
      startExamPaper(paper, 0, true);
      setBatchModalInitialTab(initialTab);
      setBatchModalOpen(true);
    },
    [
      questionStatusMap,
      subjectTests,
      selectedSubjectId,
      startExamPaper,
      handleAnalyzeSavedQuestionFromHub,
      handlePracticeFreshQuestion,
    ],
  );

  const isStudioActive = Boolean(activePaper && activeQuestion);
  useEffect(() => {
    onStudioActiveChange?.(isStudioActive);
    return () => onStudioActiveChange?.(false);
  }, [isStudioActive, onStudioActiveChange]);

  const isCalculatorVisible = Boolean(isStudioActive && calcOpen);
  useEffect(() => {
    onCalculatorOpenChange?.(isCalculatorVisible);
    return () => onCalculatorOpenChange?.(false);
  }, [isCalculatorVisible, onCalculatorOpenChange]);

  const isBatchModalVisible = Boolean(isStudioActive && batchModalOpen);
  useEffect(() => {
    onBatchModalOpenChange?.(isBatchModalVisible);
    return () => onBatchModalOpenChange?.(false);
  }, [isBatchModalVisible, onBatchModalOpenChange]);

  // =========================================================================
  // VIEW 1: DESCRIPTIVE DASHBOARD (Pop-Quiz-Style Calendar, Chapter/Standard, Random, Custom)
  // =========================================================================
  if (!activePaper || !activeQuestion) {
    const activeSubject = SUBJECT_MAP[selectedSubjectId] || SUBJECT_MAP.fr;
    const subjectVaultCount = vaultEntries.filter((e) => e.subjectId === selectedSubjectId).length;
    const hasLockedSubjectVault = !activeVaultKey && subjectVaultCount > 0;

    const selectedQuestionsPending = selectedQuestionsPaper
      ? selectedQuestionsPaper.questions.filter(
          (q) => getQuestionStatusInfo(q.id, questionStatusMap).status === 'saved_pending',
        )
      : [];

    const filteredRandomPool = filterQuestionsByStatus(
      allSubjectQuestions,
      questionStatusMap,
      randomStatusFilters,
    );

    return (
      <div className="max-w-7xl mx-auto px-2 sm:px-4 py-2 sm:py-4 space-y-6">
        {/* Header Banner (matching Pop Quiz dashboard aesthetic) */}
        <header
          data-tour="desc-header"
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                CA Final Descriptive Answer Lab
              </h1>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {subjectTests.length} {subjectTests.length === 1 ? 'date' : 'dates'} ·{' '}
                {allSubjectQuestions.length} sub-parts in {activeSubject.shortName}
              </span>
            </div>
            <p className="text-sm text-slate-600 max-w-2xl">
              Practice by calendar date, chapter/standard, or random mix — filter out already
              answered questions, evaluate pending PDFs in 1 batch AI call, or reattempt graded
              answers anytime.
            </p>
            {allSubjectQuestions.length > 0 && (
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 font-mono tabular-nums">
                <span className="text-emerald-700 font-semibold">
                  {subjectStatusCounts.evaluated} evaluated
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-semibold">
                  {subjectStatusCounts.saved_pending} saved pending AI
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-600">
                  {subjectStatusCounts.unanswered} unanswered
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasLockedSubjectVault && (
              <button
                type="button"
                onClick={() => onRequestUnlockVault()}
                className="px-3.5 py-2 text-xs font-semibold bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                Unlock Statuses
              </button>
            )}
            <button
              type="button"
              data-tour="desc-vault-btn"
              onClick={() => {
                setDrawerInitialTab('vault');
                setDrawerOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              Private Vault ({vaultEntries.length})
            </button>
          </div>
        </header>

        {/* Subject Switcher Bar (matching Pop Quiz tabs) */}
        <div
          role="tablist"
          aria-label="Filter descriptive tests by CA Final subject"
          className="flex flex-wrap items-center gap-2"
        >
          {SUBJECTS.map((subj) => {
            const isSelected = subj.id === selectedSubjectId;
            const stats = subjectCountBySubject[subj.id];
            return (
              <button
                key={subj.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setSelectedSubjectId(subj.id);
                  setSearchQuery('');
                }}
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

        {/* Error / Busy Feedback Banner */}
        {(hubActionError || hubActionBusy) && (
          <div
            className={`rounded-xl px-4 py-3 text-xs flex items-center gap-2 border ${
              hubActionError
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-[#EFF6FF] border-blue-200 text-[#1D4ED8]'
            }`}
          >
            {hubActionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span>
              {hubActionError || 'Decrypting your saved answer from Private Vault…'}
            </span>
          </div>
        )}

        {/* Mode Segmented Control + Inline Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div
            data-tour="desc-mode-tabs"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl self-start"
          >
            {(
              [
                { id: 'date', label: 'Date-Wise Calendar', icon: Calendar },
                { id: 'standard', label: 'Chapter / Standard', icon: Layers },
                { id: 'random', label: 'Random Mix', icon: Shuffle },
                { id: 'custom', label: 'Custom Question', icon: Plus },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setHubMode(id)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  hubMode === id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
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
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          )}
        </div>

        {/* Sticky Multi-Question Selection Action Bar (persists across Calendar, Search & Chapter views) */}
        {selectedQuestionsPaper && (
          <div
            data-testid="selected-questions-bar"
            className="sticky top-16 z-20 p-3.5 bg-slate-900 text-white rounded-xl shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="text-xs flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold">
                {selectedQuestionsPaper.questions.length} Question
                {selectedQuestionsPaper.questions.length === 1 ? '' : 's'} Selected
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-200">
                {selectedQuestionsPaper.totalMarks} Marks
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-sky-300">
                {selectedQuestionsPaper.timeAllowedMinutes} min (2.5m/mark)
              </span>
              {selectedQuestionsPending.length > 0 && (
                <>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums text-amber-300">
                    {selectedQuestionsPending.length} pending AI
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedQuestionIds([])}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Clear
              </button>
              {selectedQuestionsPending.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    handleOpenBatchForQuestions(selectedQuestionsPaper.questions, 'questionwise')
                  }
                  className="px-3.5 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Batch AI Selected ({selectedQuestionsPaper.questions.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => startExamPaper(selectedQuestionsPaper, 0, true)}
                className="px-4 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg whitespace-nowrap cursor-pointer"
              >
                Start Selected ({selectedQuestionsPaper.questions.length})
              </button>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* MODE 1: DATE-WISE CALENDAR (Pop Quiz 5/7 Split Layout)           */}
        {/* =============================================================== */}
        {hubMode === 'date' && (
          <div data-tour="desc-calendar-workspace" className="space-y-4">
            {searchQuery.trim() ? (
              (() => {
                const searchCounts = countQuestionsByStatus(searchedSubParts, questionStatusMap);
                const visibleSearch = filterQuestionsByStatus(
                  searchedSubParts,
                  questionStatusMap,
                  dateStatusFilters,
                );
                return (
                  <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">
                          Search results for &ldquo;{searchQuery}&rdquo;
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {visibleSearch.length} of {searchedSubParts.length} matching sub-parts
                          shown
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            { key: 'unanswered', label: `Unanswered (${searchCounts.unanswered})` },
                            {
                              key: 'saved_pending',
                              label: `Pending AI (${searchCounts.saved_pending})`,
                            },
                            { key: 'evaluated', label: `Evaluated (${searchCounts.evaluated})` },
                          ] as const
                        ).map(({ key, label }) => {
                          const active = dateStatusFilters[key];
                          return (
                            <button
                              key={key}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setDateStatusFilters((prev) => ({ ...prev, [key]: !prev[key] }))
                              }
                              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                        {visibleSearch.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              toggleBulkQuestionSelection(visibleSearch.map((q) => q.id))
                            }
                            className="text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap cursor-pointer ml-1"
                          >
                            {visibleSearch.every((q) => selectedQuestionIds.includes(q.id))
                              ? 'Deselect All'
                              : 'Select All'}
                          </button>
                        )}
                      </div>
                    </div>

                    {visibleSearch.length === 0 ? (
                      <p className="py-10 text-center text-sm text-slate-500">
                        No matching questions under the active status filters.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {visibleSearch.map((q) => (
                          <DescriptiveHubQuestionRow
                            key={q.id}
                            question={q}
                            statusInfo={getQuestionStatusInfo(q.id, questionStatusMap)}
                            isChecked={selectedQuestionIds.includes(q.id)}
                            showDate
                            onToggleSelect={toggleQuestionSelection}
                            onPracticeFresh={handlePracticeFreshQuestion}
                            onOpenSaved={(question, info, openReport) =>
                              void handleOpenSavedQuestionFromHub(question, info, openReport)
                            }
                            onAnalyzeSaved={(question, info) =>
                              void handleAnalyzeSavedQuestionFromHub(question, info)
                            }
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })()
            ) : subjectTests.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-2">
                <p className="text-base font-bold text-slate-900">
                  No descriptive tests found for {activeSubject.name} yet
                </p>
                <p className="text-sm text-slate-600 max-w-lg mx-auto">
                  Upload JSON papers under{' '}
                  <span className="font-mono text-slate-800">
                    {activeSubject.shortName} &gt; Descriptive
                  </span>{' '}
                  on Google Drive, or paste any question in Custom Question mode.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5">
                  <DescriptiveCalendarWidget
                    year={calMonth.year}
                    monthIndex={calMonth.monthIndex}
                    selectedDate={selectedDate}
                    tests={subjectTests}
                    statusMap={questionStatusMap}
                    onChangeMonth={setCalMonth}
                    onSelectDate={setSelectedDate}
                  />
                </div>

                <div className="lg:col-span-7 space-y-4">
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
                        {selectedDateTests.length}{' '}
                        {selectedDateTests.length === 1 ? 'test paper' : 'test papers'}
                      </span>
                    </div>

                    {selectedDateTests.length === 0 ? (
                      <div className="py-8 text-center space-y-2">
                        <p className="text-sm font-medium text-slate-700">
                          No {activeSubject.shortName} descriptive test published on{' '}
                          {formatIsoDateReadable(selectedDate)}.
                        </p>
                        <p className="text-xs text-slate-500">
                          Click any highlighted date on the calendar or pick a date chip below the
                          calendar to inspect saved answers and practice.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-5">
                        {selectedDateTests.map((paper) => {
                          const counts = countQuestionsByStatus(paper.questions, questionStatusMap);
                          const visibleQuestions = filterQuestionsByStatus(
                            paper.questions,
                            questionStatusMap,
                            dateStatusFilters,
                          );
                          const pendingQuestions = paper.questions.filter(
                            (q) =>
                              getQuestionStatusInfo(q.id, questionStatusMap).status ===
                              'saved_pending',
                          );
                          const unansweredQuestions = paper.questions.filter(
                            (q) =>
                              getQuestionStatusInfo(q.id, questionStatusMap).status ===
                              'unanswered',
                          );
                          const allVisibleChecked =
                            visibleQuestions.length > 0 &&
                            visibleQuestions.every((q) => selectedQuestionIds.includes(q.id));

                          return (
                            <article
                              key={paper.testId}
                              className="rounded-xl border border-slate-200 overflow-hidden"
                            >
                              {/* Paper Summary Header */}
                              <div className="p-4 sm:p-5 space-y-3.5 bg-white">
                                <div className="space-y-1">
                                  <p className="text-xs font-mono text-slate-500 tabular-nums">
                                    {paper.questions.length} Sub-parts · {paper.totalMarks} Marks ·{' '}
                                    {paper.timeAllowedMinutes} min
                                  </p>
                                  <h3 className="text-base font-bold text-slate-900 leading-snug">
                                    {paper.title}
                                  </h3>
                                  <div className="text-xs flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums pt-0.5">
                                    <span className="text-emerald-700 font-semibold">
                                      {counts.evaluated} evaluated
                                    </span>
                                    <span className="text-slate-300">·</span>
                                    <span className="text-amber-700 font-semibold">
                                      {counts.saved_pending} pending AI
                                    </span>
                                    <span className="text-slate-300">·</span>
                                    <span className="text-slate-500">
                                      {counts.unanswered} unanswered
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => startExamPaper(paper, 0, true)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                                    Start Full Test ({paper.timeAllowedMinutes}m)
                                  </button>

                                  {unansweredQuestions.length > 0 &&
                                    unansweredQuestions.length < paper.questions.length && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const sub = buildSelectedQuestionsDescriptiveTest(
                                            subjectTests,
                                            unansweredQuestions.map((q) => q.id),
                                            selectedSubjectId,
                                          );
                                          if (sub) startExamPaper(sub, 0, true);
                                        }}
                                        className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                      >
                                        Practice Unanswered ({unansweredQuestions.length})
                                      </button>
                                    )}

                                  {pendingQuestions.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenBatchForQuestions(pendingQuestions, 'questionwise')
                                      }
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                    >
                                      <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                                      Analyze Pending ({pendingQuestions.length}) in 1 AI Call
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Status Filter Strip + Question List */}
                              <div className="border-t border-slate-200 bg-slate-50/70 px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {(
                                    [
                                      {
                                        key: 'unanswered',
                                        label: `Unanswered (${counts.unanswered})`,
                                      },
                                      {
                                        key: 'saved_pending',
                                        label: `Pending AI (${counts.saved_pending})`,
                                      },
                                      {
                                        key: 'evaluated',
                                        label: `Evaluated (${counts.evaluated})`,
                                      },
                                    ] as const
                                  ).map(({ key, label }) => {
                                    const active = dateStatusFilters[key];
                                    return (
                                      <button
                                        key={key}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                          setDateStatusFilters((prev) => ({
                                            ...prev,
                                            [key]: !prev[key],
                                          }))
                                        }
                                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                          active
                                            ? 'bg-white border-slate-300 text-slate-900 shadow-2xs'
                                            : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800'
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  })}
                                </div>

                                {visibleQuestions.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      toggleBulkQuestionSelection(visibleQuestions.map((q) => q.id))
                                    }
                                    className="text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap cursor-pointer"
                                  >
                                    {allVisibleChecked ? 'Deselect Shown' : 'Select Shown'}
                                  </button>
                                )}
                              </div>

                              {visibleQuestions.length === 0 ? (
                                <div className="p-6 text-center bg-white space-y-2">
                                  <p className="text-xs text-slate-500">
                                    No questions match the selected status toggles above.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDateStatusFilters({
                                        unanswered: true,
                                        saved_pending: true,
                                        evaluated: true,
                                      })
                                    }
                                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                                  >
                                    Show all {paper.questions.length} questions
                                  </button>
                                </div>
                              ) : (
                                <div className="divide-y divide-slate-100 bg-white">
                                  {visibleQuestions.map((q) => (
                                    <DescriptiveHubQuestionRow
                                      key={q.id}
                                      question={q}
                                      statusInfo={getQuestionStatusInfo(q.id, questionStatusMap)}
                                      isChecked={selectedQuestionIds.includes(q.id)}
                                      onToggleSelect={toggleQuestionSelection}
                                      onPracticeFresh={handlePracticeFreshQuestion}
                                      onOpenSaved={(question, info, openReport) =>
                                        void handleOpenSavedQuestionFromHub(
                                          question,
                                          info,
                                          openReport,
                                        )
                                      }
                                      onAnalyzeSaved={(question, info) =>
                                        void handleAnalyzeSavedQuestionFromHub(question, info)
                                      }
                                    />
                                  ))}
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* MODE 2: CHAPTER / STANDARD BUILDER (Pop Quiz Grid + Smart Filter) */}
        {/* =============================================================== */}
        {hubMode === 'standard' && (
          <div className="space-y-5">
            {subjectTopics.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                No indexed standards available for {activeSubject.name} yet.
              </div>
            ) : (
              (() => {
                const visibleTopics = subjectTopics.filter(
                  (b) =>
                    !searchQuery.trim() ||
                    b.topic.toLowerCase().includes(searchQuery.trim().toLowerCase()),
                );
                const allVisibleSelected =
                  visibleTopics.length > 0 &&
                  visibleTopics.every((b) => selectedTopics.includes(b.topic));

                const topicPoolCounts = selectedTopicsPaper
                  ? countQuestionsByStatus(selectedTopicsPaper.questions, questionStatusMap)
                  : { total: 0, unanswered: 0, saved_pending: 0, evaluated: 0 };

                const filteredTopicMarks = filteredSelectedTopicsQuestions.reduce(
                  (s, q) => s + q.marks,
                  0,
                );
                const filteredTopicMins = Math.round(
                  filteredTopicMarks * STANDARD_MINUTES_PER_MARK,
                );
                const pendingInSelectedTopics = selectedTopicsPaper
                  ? selectedTopicsPaper.questions.filter(
                      (q) =>
                        getQuestionStatusInfo(q.id, questionStatusMap).status === 'saved_pending',
                    )
                  : [];

                return (
                  <>
                    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                        <div className="space-y-1">
                          <h2 className="text-lg font-bold text-slate-900">
                            Build a Chapter / Standard Set ({activeSubject.shortName})
                          </h2>
                          <p className="text-xs text-slate-600">
                            Pick one or more standards below, then toggle whether to include
                            unanswered, saved pending-AI, or already-evaluated questions—so you
                            never manually sift past completed answers.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (allVisibleSelected) {
                                const remove = new Set(visibleTopics.map((b) => b.topic));
                                setSelectedTopics((prev) => prev.filter((t) => !remove.has(t)));
                              } else {
                                setSelectedTopics((prev) =>
                                  Array.from(
                                    new Set([...prev, ...visibleTopics.map((b) => b.topic)]),
                                  ),
                                );
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                          >
                            {allVisibleSelected ? 'Deselect all' : 'Select all'}
                          </button>
                          {selectedTopics.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedTopics([])}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Pop-Quiz-style 4-column Topic Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {visibleTopics.map((bucket) => {
                          const active = selectedTopics.includes(bucket.topic);
                          const bucketPaper = buildMultiStandardDescriptiveTest(
                            subjectTests,
                            [bucket.topic],
                            selectedSubjectId,
                          );
                          const bCounts = bucketPaper
                            ? countQuestionsByStatus(bucketPaper.questions, questionStatusMap)
                            : { total: bucket.count, unanswered: bucket.count, saved_pending: 0, evaluated: 0 };

                          return (
                            <button
                              key={bucket.topic}
                              type="button"
                              aria-pressed={active}
                              onClick={() => toggleTopicSelection(bucket.topic)}
                              className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                                  : 'bg-slate-50/70 border-slate-200 text-slate-800 hover:border-slate-300'
                              }`}
                            >
                              <p className="text-xs font-semibold truncate">{bucket.topic}</p>
                              <p
                                className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                                  active ? 'text-[#2563EB]' : 'text-slate-500'
                                }`}
                              >
                                {bucket.count} {bucket.count === 1 ? 'Q' : 'Qs'} ·{' '}
                                {bucket.totalMarks}M
                                {bCounts.evaluated > 0 ? ` · ${bCounts.evaluated} graded` : ''}
                                {bCounts.saved_pending > 0 ? ` · ${bCounts.saved_pending} pending` : ''}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      {/* Status Inclusion Toggles & Primary Launch Bar */}
                      <div
                        data-testid="selected-chapters-bar"
                        className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-700">
                            Include questions by saved status
                          </p>
                          <div className="flex flex-wrap items-center gap-3">
                            {(
                              [
                                {
                                  key: 'unanswered',
                                  label: 'Unanswered',
                                  count: topicPoolCounts.unanswered,
                                },
                                {
                                  key: 'saved_pending',
                                  label: 'Saved · Pending AI',
                                  count: topicPoolCounts.saved_pending,
                                },
                                {
                                  key: 'evaluated',
                                  label: 'Evaluated (Reattempt)',
                                  count: topicPoolCounts.evaluated,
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
                                  {label}
                                  {selectedTopicsPaper ? (
                                    <span className="font-mono tabular-nums text-slate-500 ml-1">
                                      ({count})
                                    </span>
                                  ) : null}
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {pendingInSelectedTopics.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenBatchForQuestions(pendingInSelectedTopics, 'questionwise')
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                              Analyze Pending ({pendingInSelectedTopics.length}) in 1 AI Call
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={filteredSelectedTopicsQuestions.length === 0}
                            onClick={() => {
                              const built = buildSelectedQuestionsDescriptiveTest(
                                subjectTests,
                                filteredSelectedTopicsQuestions.map((q) => q.id),
                                selectedSubjectId,
                              );
                              if (built) startExamPaper(built, 0, true);
                            }}
                            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {filteredSelectedTopicsQuestions.length > 0
                                ? `Start Filtered (${filteredSelectedTopicsQuestions.length} Qs · ${filteredTopicMins}m)`
                                : selectedTopics.length > 0
                                  ? 'No Matching Status Selected'
                                  : 'Select Standards to Start'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Live Matching Questions Preview List (lets user inspect, review, analyze, or hand-pick) */}
                    {selectedTopicsPaper && (
                      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs text-slate-600">
                            <span className="font-semibold text-slate-900">
                              Matching Questions ({filteredSelectedTopicsQuestions.length} of{' '}
                              {selectedTopicsPaper.questions.length})
                            </span>
                            {topicPoolCounts.evaluated > 0 && !chapterStatusFilters.evaluated && (
                              <span className="text-slate-500 ml-2">
                                · {topicPoolCounts.evaluated} already evaluated hidden
                              </span>
                            )}
                          </div>
                          {filteredSelectedTopicsQuestions.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                toggleBulkQuestionSelection(
                                  filteredSelectedTopicsQuestions.map((q) => q.id),
                                )
                              }
                              className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                            >
                              {filteredSelectedTopicsQuestions.every((q) =>
                                selectedQuestionIds.includes(q.id),
                              )
                                ? 'Deselect All Shown'
                                : 'Select All Shown'}
                            </button>
                          )}
                        </div>

                        {filteredSelectedTopicsQuestions.length === 0 ? (
                          <div className="p-8 text-center space-y-2">
                            <p className="text-sm font-medium text-slate-700">
                              All {selectedTopicsPaper.questions.length} question
                              {selectedTopicsPaper.questions.length === 1 ? '' : 's'} in the
                              selected standard{selectedTopics.length === 1 ? '' : 's'} are excluded
                              by your status checkboxes above.
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setChapterStatusFilters({
                                  unanswered: true,
                                  saved_pending: true,
                                  evaluated: true,
                                })
                              }
                              className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer"
                            >
                              Show All Statuses (Including Evaluated)
                            </button>
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {filteredSelectedTopicsQuestions.map((q) => (
                              <DescriptiveHubQuestionRow
                                key={q.id}
                                question={q}
                                statusInfo={getQuestionStatusInfo(q.id, questionStatusMap)}
                                isChecked={selectedQuestionIds.includes(q.id)}
                                showDate
                                onToggleSelect={toggleQuestionSelection}
                                onPracticeFresh={handlePracticeFreshQuestion}
                                onOpenSaved={(question, info, openReport) =>
                                  void handleOpenSavedQuestionFromHub(question, info, openReport)
                                }
                                onAnalyzeSaved={(question, info) =>
                                  void handleAnalyzeSavedQuestionFromHub(question, info)
                                }
                              />
                            ))}
                          </div>
                        )}
                      </section>
                    )}
                  </>
                );
              })()
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* MODE 3: RANDOM MIX (Pop Quiz Layout + Status Pool Toggles)       */}
        {/* =============================================================== */}
        {hubMode === 'random' && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 max-w-2xl">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900">
                Random Cross-Date Mix ({activeSubject.shortName})
              </h2>
              <p className="text-sm text-slate-600">
                Draws sub-parts randomly across all {subjectTests.length}{' '}
                {subjectTests.length === 1 ? 'date' : 'dates'} ({allSubjectQuestions.length} total
                sub-parts) and automatically sets the exam clock at 2.5 minutes per mark.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Number of questions</p>
              <div className="flex flex-wrap items-center gap-2">
                {[1, 2, 3, 5, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRandomCount(n)}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-xl cursor-pointer transition-colors ${
                      randomCount === n
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {n} {n === 1 ? 'Question' : 'Questions'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold text-slate-700">Draw randomly from</p>
              <div className="flex flex-wrap items-center gap-4">
                {(
                  [
                    {
                      key: 'unanswered',
                      label: 'Unanswered',
                      count: subjectStatusCounts.unanswered,
                    },
                    {
                      key: 'saved_pending',
                      label: 'Saved · Pending AI',
                      count: subjectStatusCounts.saved_pending,
                    },
                    {
                      key: 'evaluated',
                      label: 'Evaluated (Reattempt)',
                      count: subjectStatusCounts.evaluated,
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
                        setRandomStatusFilters((prev) => ({ ...prev, [key]: e.target.checked }))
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
                Eligible pool: {filteredRandomPool.length} sub-part
                {filteredRandomPool.length === 1 ? '' : 's'}
              </p>
            </div>

            <button
              type="button"
              disabled={filteredRandomPool.length === 0}
              onClick={() => {
                const shuffled = [...filteredRandomPool].sort(() => Math.random() - 0.5);
                const pickedIds = shuffled.slice(0, randomCount).map((q) => q.id);
                const built = buildSelectedQuestionsDescriptiveTest(
                  subjectTests,
                  pickedIds,
                  selectedSubjectId,
                );
                if (built) startExamPaper(built, 0, true);
              }}
              className="px-5 py-2.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white rounded-xl inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              {filteredRandomPool.length > 0
                ? `Launch Random Mix (${Math.min(randomCount, filteredRandomPool.length)} Qs)`
                : 'No Questions in Selected Pool'}
            </button>
          </section>
        )}

        {/* =============================================================== */}
        {/* MODE 4: CUSTOM QUESTION                                         */}
        {/* =============================================================== */}
        {hubMode === 'custom' && (
          <form
            onSubmit={handleLaunchCustomQuestion}
            className="p-6 bg-white border border-slate-200 rounded-2xl space-y-4 max-w-2xl"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900">Paste Any Question</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Timer automatically allocates{' '}
                {Math.round((Number(customMarks) || 8) * STANDARD_MINUTES_PER_MARK)} minutes (2.5
                min/mark).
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
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#2563EB]"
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
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:border-[#2563EB]"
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
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#2563EB]"
              />
            </label>
            {customError && <p className="text-xs text-rose-600">{customError}</p>}
            <button
              type="submit"
              className="px-4 py-2.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-xl cursor-pointer"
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
          allTests={descriptiveTests}
          defaultSubjectFilter={selectedSubjectId}
          decryptedPayloadsById={decryptedVaultPayloadsById}
          isLoadingVault={isLoadingVault}
          activeVaultKey={activeVaultKey}
          onRequestUnlockVault={() => onRequestUnlockVault()}
          onRefreshVault={refreshVaultEntries}
          onLoadDecryptedIntoStudio={handleLoadVaultPayload}
          onAnalyzeDecryptedInStudio={handleAnalyzeVaultPayload}
          onReattemptQuestionFresh={(payload) =>
            handlePracticeFreshQuestion(buildQuestionFromVaultPayload(payload))
          }
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE EXAM STUDIO (Studio Top Bar + Resizable Question & Answer Split)
  // =========================================================================
  const timerIsUrgent = timerInitialSeconds > 0 && timerSecondsLeft <= Math.min(300, timerInitialSeconds * 0.15);
  const isNotebookFullQuestion = splitPercent >= 88;

  const questionPaneContent = (
    <div
      data-testid="pinned-question-strip"
      className="px-4 sm:px-6 py-3.5 max-w-5xl mx-auto space-y-3"
    >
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
          <h2 className="text-sm sm:text-base font-bold text-slate-900 mt-0.5">
            {activeQuestion.parentTitle || activeQuestion.title}
          </h2>
        </div>

        {splitOrientation === 'horizontal' && (
          <button
            type="button"
            onClick={() =>
              handleSplitPercentChange(
                isNotebookFullQuestion
                  ? getStudioSplitPresetPercent('balanced', splitOrientation)
                  : getStudioSplitPresetPercent('question', splitOrientation),
              )
            }
            className={`hidden lg:inline-flex px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              isNotebookFullQuestion
                ? 'bg-sky-600 text-white hover:bg-sky-700'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {isNotebookFullQuestion ? 'Restore Split' : 'Full Question'}
          </button>
        )}
      </div>

      <div className="space-y-3 text-sm leading-relaxed text-slate-800">
        {activeQuestion.commonScenario && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
            <button
              type="button"
              onClick={() => setShowCommonScenario((s) => !s)}
              className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              Common Case Scenario ({activeQuestion.questionNo})
              {showCommonScenario ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {showCommonScenario && (
              <p className="text-xs sm:text-[13px] text-slate-700 whitespace-pre-line leading-relaxed">
                {activeQuestion.commonScenario}
              </p>
            )}
          </div>
        )}
        <p className="whitespace-pre-line text-slate-800">{activeQuestion.prompt}</p>
      </div>
    </div>
  );

  const workspacePaneContent = (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-5 py-3 space-y-3">
      {/* Slim Mode Switcher (Canvas vs PDF vs Handwritten Images) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          data-tour="desc-studio-modes"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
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
              onClick={() => handleSwitchAnswerMode(id)}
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

        {/* Quick Sub-part Page Switcher when multi-part paper is active */}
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
                Analyzed directly by CA Craft AI. Saving to vault automatically encrypts your files
                using your login password&apos;s key—unreadable to everyone else, including admins.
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

          {isRestoringVaultFiles && (
            <div className="flex items-center gap-2 text-xs text-sky-700 bg-sky-50 border border-sky-200 px-3 py-2 rounded-lg">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Decrypting your saved answer file from Private Vault…</span>
            </div>
          )}

          {!isRestoringVaultFiles &&
            attachments.length === 0 &&
            matchingSavedFileVaultEntry &&
            matchingSavedFileVaultEntry.encryptionAlgo === 'AES-256-GCM-WRAPPED' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 py-2.5 rounded-lg">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>
                    A saved{' '}
                    {matchingSavedFileVaultEntry.mode === 'pdf' ? 'answer PDF' : 'handwritten photo set'}{' '}
                    for this question is already in your Private Vault.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleManualLoadSavedVaultFile()}
                  className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md shrink-0 cursor-pointer"
                >
                  Load Saved {matchingSavedFileVaultEntry.mode === 'pdf' ? 'PDF' : 'Photos'}
                </button>
              </div>
            )}

          {restoredVaultNotice && attachments.length > 0 && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
              <span>{restoredVaultNotice}</span>
            </p>
          )}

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
                        {att.sourceVaultEntryId ? ' · Saved in Vault' : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${att.fileName}`}
                    onClick={() => {
                      const next = attachments.filter((a) => a.id !== att.id);
                      setAttachments(next);
                      if (activeQuestion) {
                        setAttachmentsByQuestionId((prev) => {
                          if (next.length === 0) {
                            const copy = { ...prev };
                            delete copy[activeQuestion.id];
                            return copy;
                          }
                          return {
                            ...prev,
                            [activeQuestion.id]: {
                              mode: answerMode,
                              attachments: next,
                              notes: uploadNotes,
                            },
                          };
                        });
                        if (next.length === 0) {
                          manuallyClearedVaultQuestionsRef.current.add(activeQuestion.id);
                          setRestoredVaultNotice(null);
                        }
                      }
                    }}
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
      {fallbackModelBanner && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
          {fallbackModelBanner}
        </div>
      )}
      {vaultSaveBanner && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 inline-flex items-center gap-2 w-full">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{vaultSaveBanner}</span>
        </div>
      )}

      {/* Clean Bottom Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-tour="desc-studio-save"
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

          {activePaper.questions.length > 1 && (
            <button
              type="button"
              data-tour="desc-studio-batch"
              disabled={!communityUser}
              onClick={() => {
                setBatchModalInitialTab('combined');
                setBatchModalOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-sky-200 hover:border-sky-400 text-sky-900 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Layers className="w-3.5 h-3.5 text-sky-600" />
              Batch Paper ({activePaper.questions.length}Q · 1 AI Call)
            </button>
          )}
        </div>

        <button
          type="button"
          data-tour="desc-studio-ai"
          disabled={isAnalyzing || isRestoringVaultFiles || !communityUser}
          onClick={() => void handleRunAiAnalysis()}
          className="px-5 py-2.5 text-xs font-semibold bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white rounded-lg inline-flex items-center gap-2 shadow-xs cursor-pointer"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Evaluating with CA Craft AI...
            </>
          ) : isRestoringVaultFiles ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading Saved File from Vault...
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
  );

  return (
    <div
      data-testid="descriptive-exam-studio"
      className={
        isFullScreen
          ? 'fixed inset-0 z-40 bg-slate-50 flex flex-col overflow-hidden'
          : 'flex flex-col space-y-2.5'
      }
    >
      {/* PINNED STUDIO CONTROL BAR */}
      <div
        data-testid="pinned-studio-bar"
        className={`bg-white px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 ${
          isFullScreen
            ? 'border-b border-slate-200 shadow-xs'
            : 'rounded-xl border border-slate-200 shadow-xs'
        }`}
      >
        {/* Left: Back + Question / Sub-part Navigator */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              handleManualSave();
              setIsFullScreen(false);
              timerStateRef.current = pauseWallClockTimer(timerStateRef.current);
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

        {/* Right: Exam Timer + Calculator + Report/Vault + Split Orientation + Full Screen */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 px-2 py-1 bg-slate-100 rounded-lg text-xs">
            <Clock className={`w-3.5 h-3.5 ${timerIsUrgent ? 'text-rose-600' : 'text-slate-500'}`} />
            {editingTimerMins ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const mins = Math.min(240, Math.max(1, Number(customTimerMinsInput) || 15));
                  const nextSecs = mins * 60;
                  timerStateRef.current = createWallClockTimer(nextSecs, { running: timerRunning });
                  setTimerInitialSeconds(nextSecs);
                  setTimerSecondsLeft(nextSecs);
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
              onClick={() => {
                if (timerRunning) {
                  timerStateRef.current = pauseWallClockTimer(timerStateRef.current);
                  setTimerSecondsLeft(readWallClockTimer(timerStateRef.current).remainingSeconds);
                  setTimerRunning(false);
                } else {
                  if (readWallClockTimer(timerStateRef.current).remainingMs <= 0) return;
                  timerStateRef.current = resumeWallClockTimer(timerStateRef.current);
                  setTimerRunning(true);
                }
              }}
              className="p-0.5 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              aria-label="Reset timer"
              onClick={() => {
                timerStateRef.current = createWallClockTimer(timerInitialSeconds, {
                  running: false,
                });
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
            data-tour="desc-studio-calc"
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

          {activePaper.questions.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setBatchModalInitialTab('combined');
                setBatchModalOpen(true);
              }}
              title="Upload 1 combined PDF to split & save per question, or merge question-wise PDFs into 1 AI batch call"
              className="px-2.5 py-1.5 text-xs font-semibold bg-sky-50 border border-sky-200 hover:bg-sky-100 text-sky-900 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-sky-600" />
              <span className="hidden sm:inline">Batch Paper</span>
            </button>
          )}

          {onStartStudioTour && (
            <button
              type="button"
              onClick={onStartStudioTour}
              aria-label="Start Studio tour"
              title="Quick tour of Studio tools (Calculator, Tables, PDF/Photos, Vault, Batch AI)"
              className="p-1.5 text-slate-600 bg-slate-100 hover:bg-blue-50 hover:text-[#2563EB] rounded-lg transition-colors cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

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
            onClick={handleToggleSplitOrientation}
            aria-label={
              splitOrientation === 'vertical'
                ? 'Switch to side-by-side split'
                : 'Switch to top-bottom stacked split'
            }
            title={
              splitOrientation === 'vertical'
                ? 'Switch to Side-by-Side Split'
                : 'Switch to Top/Bottom Stacked Split'
            }
            className="hidden lg:inline-flex px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {splitOrientation === 'vertical' ? (
              <>
                <Columns2 className="w-3.5 h-3.5" />
                <span>Side-by-Side</span>
              </>
            ) : (
              <>
                <Rows2 className="w-3.5 h-3.5" />
                <span>Stacked</span>
              </>
            )}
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

      {/* RESIZABLE TWO-PANE WORKSPACE: QUESTION PANE <-> ANSWER CANVAS */}
      <ResizableStudioSplit
        orientation={splitOrientation}
        splitPercent={splitPercent}
        onSplitChange={handleSplitPercentChange}
        isFullScreen={isFullScreen}
        questionPane={questionPaneContent}
        workspacePane={workspacePaneContent}
        onQuickOpenMode={(nextMode) => handleSwitchAnswerMode(nextMode)}
      />

      {/* ON-DEMAND FLOATING RESIZABLE NUMPAD CALCULATOR */}
      <FloatingCalculatorWidget
        isOpen={calcOpen}
        onClose={() => setCalcOpen(false)}
        savedVars={savedVars}
        onSaveVariable={(v) => setSavedVars((prev) => [v, ...prev])}
        onDeleteVariable={(id) => setSavedVars((prev) => prev.filter((v) => v.id !== id))}
        onInsertValue={(text) => canvasEditorRef.current?.insertValue(text)}
        onInsertScheduleTable={(rows) => canvasEditorRef.current?.insertMatrixTable(rows)}
        activeTourStepId={activeTourStepId}
        onStartCalculatorTour={onStartCalculatorTour}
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
        allTests={descriptiveTests}
        defaultSubjectFilter={selectedSubjectId}
        decryptedPayloadsById={decryptedVaultPayloadsById}
        isLoadingVault={isLoadingVault}
        activeVaultKey={activeVaultKey}
        onRequestUnlockVault={() => onRequestUnlockVault()}
        onRefreshVault={refreshVaultEntries}
        onLoadDecryptedIntoStudio={handleLoadVaultPayload}
        onAnalyzeDecryptedInStudio={handleAnalyzeVaultPayload}
        onReattemptQuestionFresh={(payload) =>
          handlePracticeFreshQuestion(buildQuestionFromVaultPayload(payload))
        }
      />

      {/* MULTI-QUESTION BATCH ANALYZE & SMART PDF SPLIT/MERGE MODAL */}
      <DescriptiveBatchModal
        key={activePaper.testId}
        isOpen={batchModalOpen}
        initialTab={batchModalInitialTab}
        onClose={() => setBatchModalOpen(false)}
        paper={activePaper}
        activeTourStepId={activeTourStepId}
        onStartBatchTour={onStartBatchTour}
        communityUser={communityUser}
        activeVaultKey={activeVaultKey}
        onRequestUnlockVault={onRequestUnlockVault}
        vaultEntries={vaultEntries}
        pagesByQuestionId={pagesByQuestionId}
        attachmentsByQuestionId={
          activeQuestion
            ? {
                ...attachmentsByQuestionId,
                ...(attachments.length > 0 || uploadNotes.trim()
                  ? {
                      [activeQuestion.id]: {
                        mode: answerMode,
                        attachments,
                        notes: uploadNotes,
                      },
                    }
                  : {}),
              }
            : attachmentsByQuestionId
        }
        onAttachQuestionFileInSession={(questionId, mode, prepared) => {
          setAttachmentsByQuestionId((prev) => ({
            ...prev,
            [questionId]: {
              mode,
              attachments: prepared,
              notes: prev[questionId]?.notes || '',
            },
          }));
          if (activeQuestion && activeQuestion.id === questionId) {
            setAnswerMode(mode);
            setAttachments(prepared);
          }
        }}
        onBatchResultsApplied={({
          results,
          evaluatedAt,
          usedFallbackModel,
          splitAttachmentsByQuestionId,
        }) => {
          if (results.length > 0) {
            setEvaluationsByQuestionId((prev) => {
              const next = { ...prev };
              for (const r of results) {
                next[r.questionId] = { evaluation: r.evaluation, evaluatedAt };
              }
              return next;
            });
          }
          if (usedFallbackModel) {
            setFallbackModelBanner(
              'Primary Flash quota was temporarily busy, so this batch automatically completed using Gemini Flash-Lite fallback.',
            );
          }
          if (splitAttachmentsByQuestionId) {
            setAttachmentsByQuestionId((prev) => {
              const next = { ...prev };
              for (const [qId, atts] of Object.entries(splitAttachmentsByQuestionId)) {
                next[qId] = {
                  mode: 'pdf',
                  attachments: atts,
                  notes: prev[qId]?.notes || '',
                };
              }
              return next;
            });
            if (activeQuestion && splitAttachmentsByQuestionId[activeQuestion.id]) {
              setAnswerMode('pdf');
              setAttachments(splitAttachmentsByQuestionId[activeQuestion.id]);
            }
          }
        }}
        onVaultUpdated={refreshVaultEntries}
        onJumpToQuestionReport={(questionId) => {
          const idx = activePaper.questions.findIndex((q) => q.id === questionId);
          if (idx >= 0 && idx !== activeQuestionIdx) {
            switchToQuestionIndex(idx);
          }
          setDrawerInitialTab('report');
          setDrawerOpen(true);
        }}
      />
    </div>
  );
};
