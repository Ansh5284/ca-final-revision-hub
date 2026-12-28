import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Calculator,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Columns2,
  FileText,
  FileUp,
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
  Square,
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
  buildRandomDescriptiveTest,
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
  buildPreparedAttachmentsFromDecrypted,
  findCatalogQuestionById,
  findMatchingVaultEntryForQuestion,
} from '../utils/descriptiveVaultHydration';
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
}

type HubMode = 'date' | 'standard' | 'random' | 'custom';

export const DescriptiveLabView: React.FC<DescriptiveLabViewProps> = ({
  descriptiveTests,
  defaultSubjectId = 'fr',
  communityUser,
  authReady,
  activeVaultKey,
  onRequestUnlockVault,
}) => {
  // Hub Discovery State
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>(defaultSubjectId);
  const [hubMode, setHubMode] = useState<HubMode>('date');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  const [randomCount, setRandomCount] = useState<number>(3);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);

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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'report' | 'vault'>('report');
  const [vaultEntries, setVaultEntries] = useState<EncryptedVaultEntryMeta[]>([]);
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

  const searchedSubParts = useMemo(
    () => searchDescriptiveSubParts(subjectTests, searchQuery),
    [subjectTests, searchQuery],
  );

  const selectedTopicsPaper = useMemo(
    () => buildMultiStandardDescriptiveTest(subjectTests, selectedTopics, selectedSubjectId),
    [subjectTests, selectedTopics, selectedSubjectId],
  );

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
    }
  }, [authReady, communityUser, refreshVaultEntries]);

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
                  setSelectedTopics([]);
                  setSelectedQuestionIds([]);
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
            {/* Multi-Question Selection Action Bar (persists across tests & search results) */}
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
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedQuestionIds([])}
                    className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => startExamPaper(selectedQuestionsPaper, 0, true)}
                    className="px-4 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Start Selected ({selectedQuestionsPaper.questions.length})
                  </button>
                </div>
              </div>
            )}

            {searchQuery.trim() ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    Showing {searchedSubParts.length} matching question
                    {searchedSubParts.length === 1 ? '' : 's'} for &ldquo;{searchQuery}&rdquo;
                  </p>
                  {searchedSubParts.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleBulkQuestionSelection(searchedSubParts.map((q) => q.id))
                      }
                      className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                    >
                      {searchedSubParts.every((q) => selectedQuestionIds.includes(q.id))
                        ? 'Deselect All Shown'
                        : 'Select All Shown'}
                    </button>
                  )}
                </div>
                {searchedSubParts.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500 bg-white border border-slate-200 rounded-xl">
                    No descriptive questions matched &ldquo;{searchQuery}&rdquo; in{' '}
                    {SUBJECT_MAP[selectedSubjectId].name}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    {searchedSubParts.map((q) => {
                      const isChecked = selectedQuestionIds.includes(q.id);
                      return (
                        <div
                          key={q.id}
                          className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isChecked ? 'bg-sky-50/50' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              aria-label={`Select ${q.questionRef || q.title}`}
                              checked={isChecked}
                              onChange={() => toggleQuestionSelection(q.id)}
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer shrink-0"
                            />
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
                      );
                    })}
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
                const paperIds = paper.questions.map((q) => q.id);
                const selectedInPaper = paperIds.filter((id) =>
                  selectedQuestionIds.includes(id),
                ).length;
                const allInPaperSelected =
                  paperIds.length > 0 && selectedInPaper === paperIds.length;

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
                          {selectedInPaper > 0 && (
                            <span className="font-mono text-sky-700">({selectedInPaper})</span>
                          )}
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
                      <div className="border-t border-slate-200 bg-slate-50/50">
                        <div className="px-5 py-2 border-b border-slate-200/80 flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>Check multiple questions across tests to build a custom set</span>
                          <button
                            type="button"
                            onClick={() => toggleBulkQuestionSelection(paperIds)}
                            className="font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap cursor-pointer"
                          >
                            {allInPaperSelected ? 'Deselect All' : 'Select All'}
                          </button>
                        </div>
                        <div className="divide-y divide-slate-100">
                          {paper.questions.map((q, idx) => {
                            const isChecked = selectedQuestionIds.includes(q.id);
                            return (
                              <div
                                key={q.id}
                                className={`px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                                  isChecked ? 'bg-sky-50/60' : 'hover:bg-white'
                                }`}
                              >
                                <div className="flex items-start gap-3 min-w-0">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${q.questionRef || `Q${idx + 1}`}`}
                                    checked={isChecked}
                                    onChange={() => toggleQuestionSelection(q.id)}
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 text-xs">
                                      <span className="font-mono font-bold text-slate-900">
                                        {q.questionRef || `Q${idx + 1}`}
                                      </span>
                                      <span className="text-slate-400">·</span>
                                      <span className="font-mono tabular-nums text-slate-600">
                                        {q.marks}M (
                                        {Math.round(q.marks * STANDARD_MINUTES_PER_MARK)}m)
                                      </span>
                                      <span className="text-slate-400">·</span>
                                      <span className="text-slate-600 truncate">
                                        {q.standardRef}
                                      </span>
                                    </div>
                                    <p className="text-xs text-slate-500 truncate mt-0.5">
                                      {q.parentTitle || q.title}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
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
                            );
                          })}
                        </div>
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
              <>
                {(() => {
                  const visibleTopics = subjectTopics.filter(
                    (b) =>
                      !searchQuery.trim() ||
                      b.topic.toLowerCase().includes(searchQuery.trim().toLowerCase()),
                  );
                  const allVisibleSelected =
                    visibleTopics.length > 0 &&
                    visibleTopics.every((b) => selectedTopics.includes(b.topic));

                  return (
                    <>
                      <div
                        data-testid="selected-chapters-bar"
                        className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                          selectedTopicsPaper
                            ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <div className="text-xs">
                          {selectedTopicsPaper ? (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-semibold">
                                {selectedTopics.length} Chapter
                                {selectedTopics.length === 1 ? '' : 's'} Selected
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono tabular-nums text-slate-200">
                                {selectedTopicsPaper.questions.length} Sub-part
                                {selectedTopicsPaper.questions.length === 1 ? '' : 's'}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono tabular-nums text-slate-200">
                                {selectedTopicsPaper.totalMarks} Marks
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono tabular-nums text-sky-300">
                                {selectedTopicsPaper.timeAllowedMinutes} min
                              </span>
                            </div>
                          ) : (
                            <span>
                              Select one or more chapters/standards below to combine all matching
                              questions into a single timed drill.
                            </span>
                          )}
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
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                              selectedTopicsPaper
                                ? 'text-slate-300 hover:text-white'
                                : 'text-sky-700 hover:text-sky-900'
                            }`}
                          >
                            {allVisibleSelected ? 'Deselect All' : 'Select All'}
                          </button>
                          {selectedTopics.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedTopics([])}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!selectedTopicsPaper}
                            onClick={() => {
                              if (selectedTopicsPaper) {
                                startExamPaper(selectedTopicsPaper, 0, true);
                              }
                            }}
                            className="px-4 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 disabled:bg-slate-200 disabled:text-slate-400 text-slate-950 rounded-lg whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                          >
                            {selectedTopicsPaper
                              ? `Start Selected (${selectedTopicsPaper.questions.length} Qs · ${selectedTopicsPaper.timeAllowedMinutes}m)`
                              : 'Start Selected Chapters'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {visibleTopics.map((bucket) => {
                          const isSelected = selectedTopics.includes(bucket.topic);
                          return (
                            <button
                              key={bucket.topic}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => toggleTopicSelection(bucket.topic)}
                              className={`text-left p-4 rounded-xl border transition-colors flex items-start gap-3 cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-50/70 border-sky-500 ring-1 ring-sky-500/30'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                              )}
                              <div className="space-y-1 min-w-0">
                                <p className="text-sm font-semibold text-slate-900">
                                  {bucket.topic}
                                </p>
                                <p className="text-xs text-slate-500 font-mono tabular-nums">
                                  {bucket.count} sub-part{bucket.count === 1 ? '' : 's'} ·{' '}
                                  {bucket.totalMarks} Marks ·{' '}
                                  {Math.round(bucket.totalMarks * STANDARD_MINUTES_PER_MARK)} min
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </>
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
          activeVaultKey={activeVaultKey}
          onRequestUnlockVault={() => onRequestUnlockVault()}
          onRefreshVault={refreshVaultEntries}
          onLoadDecryptedIntoStudio={handleLoadVaultPayload}
          onAnalyzeDecryptedInStudio={handleAnalyzeVaultPayload}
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
              disabled={!communityUser}
              onClick={() => setBatchModalOpen(true)}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-sky-200 hover:border-sky-400 text-sky-900 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Layers className="w-3.5 h-3.5 text-sky-600" />
              Batch Paper ({activePaper.questions.length}Q · 1 AI Call)
            </button>
          )}
        </div>

        <button
          type="button"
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
              onClick={() => setBatchModalOpen(true)}
              title="Upload 1 combined PDF to split & save per question, or merge question-wise PDFs into 1 AI batch call"
              className="px-2.5 py-1.5 text-xs font-semibold bg-sky-50 border border-sky-200 hover:bg-sky-100 text-sky-900 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-sky-600" />
              <span className="hidden sm:inline">Batch Paper</span>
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
        activeVaultKey={activeVaultKey}
        onRequestUnlockVault={() => onRequestUnlockVault()}
        onRefreshVault={refreshVaultEntries}
        onLoadDecryptedIntoStudio={handleLoadVaultPayload}
        onAnalyzeDecryptedInStudio={handleAnalyzeVaultPayload}
      />

      {/* MULTI-QUESTION BATCH ANALYZE & SMART PDF SPLIT/MERGE MODAL */}
      <DescriptiveBatchModal
        key={activePaper.testId}
        isOpen={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        paper={activePaper}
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
