import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileStack,
  FileText,
  FileUp,
  HelpCircle,
  Layers,
  Loader2,
  Lock,
  Scissors,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  DescriptiveAnswerMode,
  DescriptiveEvaluation,
  DescriptiveQuestion,
  DescriptiveTestPaper,
  EncryptedVaultEntryMeta,
  PreparedAnswerAttachment,
} from '../types/archive';
import {
  analyzeDescriptiveBatchWithGemini,
  decryptVaultEntryAttachments,
  decryptVaultEntryPayload,
  MAX_BATCH_PDF_BYTES,
  MAX_BATCH_QUESTIONS,
  MAX_PDF_VAULT_BYTES,
  prepareAnswerAttachments,
  saveSubmissionToEncryptedVault,
  updateVaultEntryEvaluation,
  type BatchQuestionAnalysisInput,
} from '../services/descriptiveService';
import {
  loadDraftPageFromStorage,
  serializeAnswerPageToMarkdown,
  type SheetSegment,
} from '../utils/descriptiveCanvas';
import {
  buildPreparedAttachmentsFromDecrypted,
  findMatchingVaultEntryForQuestion,
} from '../utils/descriptiveVaultHydration';
import {
  inspectPdfPageCount,
  mergeQuestionAttachmentsIntoBatchPdf,
  parsePageRangeInput,
  splitPdfByPageRanges,
  suggestEvenPageRanges,
} from '../utils/pdfBatchTools';
import { bytesToBase64 } from '../utils/vaultCrypto';

export interface SessionQuestionAttachmentState {
  mode: DescriptiveAnswerMode;
  attachments: PreparedAnswerAttachment[];
  notes: string;
}

interface DescriptiveBatchModalProps {
  isOpen: boolean;
  initialTab?: BatchModalTab;
  onClose: () => void;
  paper: DescriptiveTestPaper;
  communityUser: User | null;
  activeVaultKey: CryptoKey | null;
  onRequestUnlockVault: (onUnlocked?: (key: CryptoKey) => void) => void;
  vaultEntries: EncryptedVaultEntryMeta[];
  pagesByQuestionId: Record<string, SheetSegment[]>;
  attachmentsByQuestionId: Record<string, SessionQuestionAttachmentState>;
  onAttachQuestionFileInSession: (
    questionId: string,
    mode: 'pdf' | 'images',
    prepared: PreparedAnswerAttachment[],
  ) => void;
  onBatchResultsApplied: (payload: {
    results: Array<{ questionId: string; evaluation: DescriptiveEvaluation }>;
    evaluatedAt: string;
    model: string;
    usedFallbackModel: boolean;
    splitAttachmentsByQuestionId?: Record<string, PreparedAnswerAttachment[]>;
  }) => void;
  onVaultUpdated: () => Promise<void>;
  onJumpToQuestionReport: (questionId: string) => void;
  activeTourStepId?: string | null;
  onStartBatchTour?: () => void;
}

type BatchModalTab = 'combined' | 'questionwise';

interface BatchCompletionSummary {
  results: Array<{
    question: DescriptiveQuestion;
    evaluation: DescriptiveEvaluation;
  }>;
  model: string;
  usedFallbackModel: boolean;
  vaultSyncedCount: number;
  vaultWarnings: string[];
  modeLabel: string;
}

export const DescriptiveBatchModal: React.FC<DescriptiveBatchModalProps> = ({
  isOpen,
  initialTab = 'combined',
  onClose,
  paper,
  communityUser,
  activeVaultKey,
  onRequestUnlockVault,
  vaultEntries,
  pagesByQuestionId,
  attachmentsByQuestionId,
  onAttachQuestionFileInSession,
  onBatchResultsApplied,
  onVaultUpdated,
  onJumpToQuestionReport,
  activeTourStepId = null,
  onStartBatchTour,
}) => {
  const [activeTab, setActiveTab] = useState<BatchModalTab>(initialTab);

  // Sync active tab smoothly while the Batch AI walkthrough explains Combined PDF vs Question-Wise PDFs
  useEffect(() => {
    if (!isOpen || !activeTourStepId) return;
    if (activeTourStepId === 'batch-combined-pdf') {
      setActiveTab('combined');
    } else if (activeTourStepId === 'batch-questionwise-pdf') {
      setActiveTab('questionwise');
    }
  }, [isOpen, activeTourStepId]);

  React.useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Tab 1: Single Combined PDF -> Split per question & Analyze in 1 AI call
  const [combinedPdf, setCombinedPdf] = useState<{
    fileName: string;
    bytes: Uint8Array;
    base64Data: string;
    totalPages: number;
  } | null>(null);
  const [combinedSelectedIds, setCombinedSelectedIds] = useState<string[]>(() =>
    paper.questions.slice(0, MAX_BATCH_QUESTIONS).map((q) => q.id),
  );
  const [pageRangeInputs, setPageRangeInputs] = useState<Record<string, string>>({});
  const [saveSplitToVault, setSaveSplitToVault] = useState(true);

  // Tab 2: Question-Wise Answers -> Merge into 1 Batch PDF & Analyze in 1 AI call
  const [questionWiseSelectedIds, setQuestionWiseSelectedIds] = useState<string[]>(() =>
    paper.questions.slice(0, MAX_BATCH_QUESTIONS).map((q) => q.id),
  );
  const [syncQuestionWiseToVault, setSyncQuestionWiseToVault] = useState(true);

  // Progress / Errors / Results
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [vaultOnlySuccess, setVaultOnlySuccess] = useState<string | null>(null);
  const [summary, setSummary] = useState<BatchCompletionSummary | null>(null);

  const combinedInputRef = useRef<HTMLInputElement | null>(null);
  const inlinePdfInputRef = useRef<HTMLInputElement | null>(null);
  const pendingInlineQuestionIdRef = useRef<string | null>(null);

  const questionMap = useMemo(() => {
    const map = new Map<string, DescriptiveQuestion>();
    for (const q of paper.questions) map.set(q.id, q);
    return map;
  }, [paper.questions]);

  // Detect best available source for each question in Question-Wise tab
  const questionSourceStatus = useMemo(() => {
    const statusMap: Record<
      string,
      {
        ready: boolean;
        kind: 'session-pdf' | 'session-images' | 'typed' | 'vault-file' | 'vault-typed' | 'none';
        label: string;
        typedText: string;
        sessionAttachments: PreparedAnswerAttachment[];
        sessionNotes: string;
        vaultEntry: EncryptedVaultEntryMeta | null;
      }
    > = {};

    for (const q of paper.questions) {
      const session = attachmentsByQuestionId[q.id];
      const inMemSegs = pagesByQuestionId[q.id];
      const storedDraft = !inMemSegs ? loadDraftPageFromStorage(q.id)?.segments : undefined;
      const typedText = serializeAnswerPageToMarkdown(inMemSegs || storedDraft || []).trim();

      const matchedVault = findMatchingVaultEntryForQuestion(vaultEntries, q.id);
      const usableVault =
        matchedVault && matchedVault.encryptionAlgo === 'AES-256-GCM-WRAPPED'
          ? matchedVault
          : null;

      if (session && session.attachments.length > 0) {
        const isImg = session.mode === 'images' || session.attachments[0].mimeType !== 'application/pdf';
        statusMap[q.id] = {
          ready: true,
          kind: isImg ? 'session-images' : 'session-pdf',
          label: isImg
            ? `${session.attachments.length} photo${session.attachments.length === 1 ? '' : 's'} attached`
            : `${session.attachments[0].fileName}`,
          typedText,
          sessionAttachments: session.attachments,
          sessionNotes: session.notes || '',
          vaultEntry: usableVault,
        };
      } else if (typedText.length >= 15) {
        statusMap[q.id] = {
          ready: true,
          kind: 'typed',
          label: `Typed canvas (${typedText.length} chars)`,
          typedText,
          sessionAttachments: [],
          sessionNotes: '',
          vaultEntry: usableVault,
        };
      } else if (usableVault && usableVault.chunkCount > 0) {
        statusMap[q.id] = {
          ready: true,
          kind: 'vault-file',
          label:
            usableVault.mode === 'pdf'
              ? 'Saved PDF in Private Vault'
              : 'Saved Photos in Private Vault',
          typedText: '',
          sessionAttachments: [],
          sessionNotes: '',
          vaultEntry: usableVault,
        };
      } else if (usableVault && usableVault.mode === 'typed') {
        statusMap[q.id] = {
          ready: true,
          kind: 'vault-typed',
          label: 'Saved typed answer in Private Vault',
          typedText: '',
          sessionAttachments: [],
          sessionNotes: '',
          vaultEntry: usableVault,
        };
      } else {
        statusMap[q.id] = {
          ready: false,
          kind: 'none',
          label: 'No answer attached yet',
          typedText: '',
          sessionAttachments: [],
          sessionNotes: '',
          vaultEntry: null,
        };
      }
    }

    return statusMap;
  }, [paper.questions, attachmentsByQuestionId, pagesByQuestionId, vaultEntries]);

  const readyQuestionIds = useMemo(
    () => paper.questions.filter((q) => questionSourceStatus[q.id]?.ready).map((q) => q.id),
    [paper.questions, questionSourceStatus],
  );

  if (!isOpen) return null;

  const handleSelectCombinedPdf = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setErrorMessage(null);
    setVaultOnlySuccess(null);
    setSummary(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setErrorMessage('Please select a PDF (.pdf) file containing your written paper answers.');
      return;
    }
    if (file.size > MAX_BATCH_PDF_BYTES) {
      setErrorMessage(
        'Combined PDF exceeds the 13.5 MB batch limit. Compress the scan or split into two smaller PDFs.',
      );
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const totalPages = await inspectPdfPageCount(bytes);
      const base64Data = bytesToBase64(bytes);
      setCombinedPdf({
        fileName: file.name,
        bytes,
        base64Data,
        totalPages,
      });

      // Pre-fill empty range inputs evenly if user hasn't typed any yet
      const hasAnyExisting = Object.values(pageRangeInputs).some((v) => v.trim().length > 0);
      if (!hasAnyExisting && totalPages > 0) {
        const activeIds =
          combinedSelectedIds.length > 0
            ? combinedSelectedIds
            : paper.questions.slice(0, MAX_BATCH_QUESTIONS).map((q) => q.id);
        const suggested = suggestEvenPageRanges(activeIds.length, totalPages);
        const nextRanges: Record<string, string> = {};
        activeIds.forEach((id, idx) => {
          nextRanges[id] = suggested[idx] || '';
        });
        setPageRangeInputs(nextRanges);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not read that PDF. Make sure it is not password-protected.',
      );
    } finally {
      if (combinedInputRef.current) combinedInputRef.current.value = '';
    }
  };

  const handleAutoFillEvenly = () => {
    if (!combinedPdf) return;
    const selectedOrdered = paper.questions
      .filter((q) => combinedSelectedIds.includes(q.id))
      .map((q) => q.id);
    if (selectedOrdered.length === 0) return;
    const suggested = suggestEvenPageRanges(selectedOrdered.length, combinedPdf.totalPages);
    const next: Record<string, string> = { ...pageRangeInputs };
    selectedOrdered.forEach((id, idx) => {
      next[id] = suggested[idx] || '';
    });
    setPageRangeInputs(next);
    setErrorMessage(null);
  };

  const toggleCombinedQuestion = (questionId: string) => {
    setCombinedSelectedIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  };

  const toggleQuestionWiseQuestion = (questionId: string) => {
    setQuestionWiseSelectedIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  };

  const handleInlineAttachPdfForQuestion = async (files: FileList | null) => {
    const qId = pendingInlineQuestionIdRef.current;
    pendingInlineQuestionIdRef.current = null;
    if (!qId || !files || files.length === 0) return;
    setErrorMessage(null);
    try {
      const prepared = await prepareAnswerAttachments('pdf', [files[0]]);
      onAttachQuestionFileInSession(qId, 'pdf', prepared);
      setQuestionWiseSelectedIds((prev) => (prev.includes(qId) ? prev : [...prev, qId]));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not attach PDF.');
    } finally {
      if (inlinePdfInputRef.current) inlinePdfInputRef.current.value = '';
    }
  };

  const validateCombinedSelections = (enforceAiBatchLimit: boolean) => {
    if (!combinedPdf) {
      setErrorMessage('Upload your combined answer PDF first.');
      return null;
    }
    const selectedQuestions = paper.questions.filter((q) => combinedSelectedIds.includes(q.id));
    if (selectedQuestions.length === 0) {
      setErrorMessage('Select at least one question to process.');
      return null;
    }
    if (enforceAiBatchLimit && selectedQuestions.length > MAX_BATCH_QUESTIONS) {
      setErrorMessage(
        `Batch AI analysis supports up to ${MAX_BATCH_QUESTIONS} questions per call. Uncheck extra questions or analyze in two batches.`,
      );
      return null;
    }

    const parsedPlan: Array<{
      question: DescriptiveQuestion;
      pages: number[];
      pageLabel: string;
    }> = [];

    for (const q of selectedQuestions) {
      const rawInput = (pageRangeInputs[q.id] || '').trim();
      if (!rawInput) {
        setErrorMessage(
          `Enter page number(s) for ${q.questionRef || q.title} (e.g. "1-3") or uncheck it.`,
        );
        return null;
      }
      const parsed = parsePageRangeInput(rawInput, combinedPdf.totalPages);
      if (!parsed.valid || parsed.pages.length === 0) {
        setErrorMessage(`${q.questionRef || q.title}: ${parsed.error || 'Invalid page range.'}`);
        return null;
      }
      parsedPlan.push({
        question: q,
        pages: parsed.pages,
        pageLabel: parsed.normalizedLabel,
      });
    }

    return parsedPlan;
  };

  const executeSplitAndSaveOnly = async (vaultKeyToUse: CryptoKey) => {
    if (!communityUser || !combinedPdf) return;
    const plan = validateCombinedSelections(false);
    if (!plan) return;

    setErrorMessage(null);
    setVaultOnlySuccess(null);
    setSummary(null);
    setBusyMessage(`Splitting ${combinedPdf.fileName} into ${plan.length} independent PDFs…`);

    try {
      const splitMap = await splitPdfByPageRanges(
        combinedPdf.bytes,
        plan.map((p) => ({
          questionId: p.question.id,
          fileNamePrefix: `${p.question.subjectId}_${p.question.questionRef || 'Q'}`,
          pages: p.pages,
        })),
      );

      let savedCount = 0;
      const warnings: string[] = [];
      const splitAttachmentsByQuestionId: Record<string, PreparedAnswerAttachment[]> = {};

      for (let i = 0; i < plan.length; i++) {
        const item = plan[i];
        const split = splitMap.get(item.question.id);
        if (!split) continue;

        setBusyMessage(
          `Encrypting & saving ${item.question.questionRef || `Q${i + 1}`} (${i + 1}/${plan.length}) to Private Vault…`,
        );

        const prepared: PreparedAnswerAttachment = {
          id: `split-${Date.now()}-${i}`,
          fileName: split.fileName,
          mimeType: 'application/pdf',
          sizeBytes: split.bytes.byteLength,
          bytes: split.bytes,
          base64Data: split.base64Data,
        };
        splitAttachmentsByQuestionId[item.question.id] = [prepared];

        if (split.bytes.byteLength > MAX_PDF_VAULT_BYTES) {
          warnings.push(
            `${item.question.questionRef || item.question.title}: split PDF (${(
              split.bytes.byteLength /
              (1024 * 1024)
            ).toFixed(1)} MB) exceeded the 3.1 MB vault cap.`,
          );
          continue;
        }

        await saveSubmissionToEncryptedVault({
          user: communityUser,
          vaultKey: vaultKeyToUse,
          question: item.question,
          mode: 'pdf',
          attachments: [prepared],
        });
        savedCount += 1;
      }

      onBatchResultsApplied({
        results: [],
        evaluatedAt: new Date().toISOString(),
        model: '',
        usedFallbackModel: false,
        splitAttachmentsByQuestionId,
      });
      await onVaultUpdated();

      setVaultOnlySuccess(
        `Saved ${savedCount} of ${plan.length} independent question PDFs into your Private Vault. Opening any of these questions later from any mode will auto-load its own PDF.` +
          (warnings.length > 0 ? ` Notes: ${warnings.join(' ')}` : ''),
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to split and save PDFs to Private Vault.',
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleSplitAndSaveOnlyClick = () => {
    if (!communityUser) {
      setErrorMessage('Sign in with your account to save split PDFs to your Private Vault.');
      return;
    }
    const plan = validateCombinedSelections(false);
    if (!plan) return;
    if (activeVaultKey) {
      void executeSplitAndSaveOnly(activeVaultKey);
    } else {
      onRequestUnlockVault((unlockedKey) => {
        void executeSplitAndSaveOnly(unlockedKey);
      });
    }
  };

  const executeCombinedBatchAnalyze = async (vaultKeyToUse: CryptoKey | null) => {
    if (!communityUser || !combinedPdf) return;
    const plan = validateCombinedSelections(true);
    if (!plan) return;

    setErrorMessage(null);
    setVaultOnlySuccess(null);
    setSummary(null);
    setBusyMessage(
      `Evaluating all ${plan.length} questions in 1 single CA Craft AI request…`,
    );

    try {
      const batchRes = await analyzeDescriptiveBatchWithGemini({
        user: communityUser,
        subjectName: paper.questions[0]?.subjectName || 'CA Final',
        combinedPdf: {
          fileName: combinedPdf.fileName,
          mimeType: 'application/pdf',
          base64Data: combinedPdf.base64Data,
        },
        items: plan.map((p) => ({
          question: p.question,
          mode: 'pdf',
          pdfPageRangeLabel: p.pageLabel,
        })),
      });

      const evalById = new Map<string, DescriptiveEvaluation>();
      for (const r of batchRes.results) {
        evalById.set(r.questionId, r.evaluation);
      }

      // Split the combined PDF per question so Studio & Private Vault store each question independently
      setBusyMessage(`Splitting ${combinedPdf.fileName} into ${plan.length} independent per-question PDFs…`);
      const splitMap = await splitPdfByPageRanges(
        combinedPdf.bytes,
        plan.map((p) => ({
          questionId: p.question.id,
          fileNamePrefix: `${p.question.subjectId}_${p.question.questionRef || 'Q'}`,
          pages: p.pages,
        })),
      );

      const splitAttachmentsByQuestionId: Record<string, PreparedAnswerAttachment[]> = {};
      const vaultWarnings: string[] = [];
      let vaultSyncedCount = 0;

      for (let i = 0; i < plan.length; i++) {
        const item = plan[i];
        const split = splitMap.get(item.question.id);
        const evalObj = evalById.get(item.question.id);
        if (!split) continue;

        const prepared: PreparedAnswerAttachment = {
          id: `split-${Date.now()}-${i}`,
          fileName: split.fileName,
          mimeType: 'application/pdf',
          sizeBytes: split.bytes.byteLength,
          bytes: split.bytes,
          base64Data: split.base64Data,
        };
        splitAttachmentsByQuestionId[item.question.id] = [prepared];

        if (saveSplitToVault && vaultKeyToUse) {
          if (split.bytes.byteLength > MAX_PDF_VAULT_BYTES) {
            vaultWarnings.push(
              `${item.question.questionRef || item.question.title} split PDF exceeded 3.1 MB vault cap (AI report still shown in Studio).`,
            );
            continue;
          }
          try {
            setBusyMessage(
              `Saving independent PDF & report for ${item.question.questionRef || `Q${i + 1}`} (${i + 1}/${plan.length}) to Private Vault…`,
            );
            await saveSubmissionToEncryptedVault({
              user: communityUser,
              vaultKey: vaultKeyToUse,
              question: item.question,
              mode: 'pdf',
              evaluation: evalObj,
              attachments: [prepared],
            });
            vaultSyncedCount += 1;
          } catch (saveErr) {
            vaultWarnings.push(
              `${item.question.questionRef || item.question.title}: ${
                saveErr instanceof Error ? saveErr.message : 'vault save failed'
              }`,
            );
          }
        }
      }

      onBatchResultsApplied({
        results: batchRes.results,
        evaluatedAt: batchRes.evaluatedAt,
        model: batchRes.model,
        usedFallbackModel: batchRes.usedFallbackModel,
        splitAttachmentsByQuestionId,
      });

      if (vaultSyncedCount > 0) {
        await onVaultUpdated();
      }

      setSummary({
        results: batchRes.results
          .map((r) => {
            const q = questionMap.get(r.questionId);
            return q ? { question: q, evaluation: r.evaluation } : null;
          })
          .filter((x): x is { question: DescriptiveQuestion; evaluation: DescriptiveEvaluation } =>
            Boolean(x),
          ),
        model: batchRes.model,
        usedFallbackModel: batchRes.usedFallbackModel,
        vaultSyncedCount,
        vaultWarnings,
        modeLabel: 'Combined PDF Split & Batch Evaluation',
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Batch AI evaluation failed. Please try again.',
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleCombinedBatchAnalyzeClick = () => {
    if (!communityUser) {
      setErrorMessage('Please sign in to run CA Craft AI batch evaluation.');
      return;
    }
    const plan = validateCombinedSelections(true);
    if (!plan) return;

    if (saveSplitToVault && !activeVaultKey) {
      onRequestUnlockVault((unlockedKey) => {
        void executeCombinedBatchAnalyze(unlockedKey);
      });
      return;
    }
    void executeCombinedBatchAnalyze(activeVaultKey);
  };

  const executeQuestionWiseBatchAnalyze = async (vaultKeyToUse: CryptoKey | null) => {
    if (!communityUser) return;
    const selectedQuestions = paper.questions.filter(
      (q) => questionWiseSelectedIds.includes(q.id) && questionSourceStatus[q.id]?.ready,
    );

    if (selectedQuestions.length === 0) {
      setErrorMessage('Select at least one ready question with a PDF, photo, canvas draft, or Vault answer.');
      return;
    }
    if (selectedQuestions.length > MAX_BATCH_QUESTIONS) {
      setErrorMessage(`Batch AI evaluation supports up to ${MAX_BATCH_QUESTIONS} questions per call.`);
      return;
    }

    setErrorMessage(null);
    setVaultOnlySuccess(null);
    setSummary(null);

    try {
      // 1. Resolve each question's attachments/typed answer (decrypting Vault entries if needed)
      const resolvedPerQuestion: Array<{
        question: DescriptiveQuestion;
        mode: DescriptiveAnswerMode;
        typedText: string;
        attachments: PreparedAnswerAttachment[];
        existingVaultEntry: EncryptedVaultEntryMeta | null;
        cameFromVault: boolean;
      }> = [];

      for (let i = 0; i < selectedQuestions.length; i++) {
        const q = selectedQuestions[i];
        const st = questionSourceStatus[q.id];

        if (st.kind === 'session-pdf' || st.kind === 'session-images') {
          resolvedPerQuestion.push({
            question: q,
            mode: st.kind === 'session-images' ? 'images' : 'pdf',
            typedText: st.sessionNotes,
            attachments: st.sessionAttachments,
            existingVaultEntry: st.vaultEntry,
            cameFromVault: Boolean(st.sessionAttachments[0]?.sourceVaultEntryId),
          });
        } else if (st.kind === 'typed') {
          resolvedPerQuestion.push({
            question: q,
            mode: 'typed',
            typedText: st.typedText,
            attachments: [],
            existingVaultEntry: st.vaultEntry,
            cameFromVault: false,
          });
        } else if ((st.kind === 'vault-file' || st.kind === 'vault-typed') && st.vaultEntry) {
          if (!vaultKeyToUse) {
            throw new Error('Your Private Vault must be unlocked to load saved answers for batch analysis.');
          }
          setBusyMessage(
            `Decrypting saved vault answer for ${q.questionRef || `Q${i + 1}`} (${i + 1}/${selectedQuestions.length})…`,
          );
          const payload = await decryptVaultEntryPayload({
            entry: st.vaultEntry,
            user: communityUser,
            vaultKey: vaultKeyToUse,
          });
          if (st.kind === 'vault-file') {
            const decryptedFiles = await decryptVaultEntryAttachments({
              entry: st.vaultEntry,
              payload,
              user: communityUser,
              vaultKey: vaultKeyToUse,
            });
            const prepared = buildPreparedAttachmentsFromDecrypted(decryptedFiles, st.vaultEntry.id, {
              savedAtIso: payload.savedAt,
              createObjectUrl: (blob) => URL.createObjectURL(blob),
            });
            resolvedPerQuestion.push({
              question: q,
              mode: payload.mode === 'images' ? 'images' : 'pdf',
              typedText: payload.typedAnswer?.trim() || '',
              attachments: prepared,
              existingVaultEntry: st.vaultEntry,
              cameFromVault: true,
            });
          } else {
            resolvedPerQuestion.push({
              question: q,
              mode: 'typed',
              typedText: payload.typedAnswer?.trim() || '',
              attachments: [],
              existingVaultEntry: st.vaultEntry,
              cameFromVault: true,
            });
          }
        }
      }

      // 2. Merge all question-wise PDFs & handwritten photos into ONE batch PDF with page mapping
      const fileItems = resolvedPerQuestion
        .filter((r) => r.attachments.length > 0)
        .map((r) => ({ questionId: r.question.id, attachments: r.attachments }));

      let combinedBatchPdf: {
        fileName: string;
        mimeType: 'application/pdf';
        base64Data: string;
      } | null = null;
      let pageRangesByQuestionId: Record<string, { startPage: number; endPage: number; label: string }> =
        {};

      if (fileItems.length > 0) {
        setBusyMessage(
          `Combining ${fileItems.length} question file${fileItems.length === 1 ? '' : 's'} into 1 batch PDF…`,
        );
        const merged = await mergeQuestionAttachmentsIntoBatchPdf(fileItems);
        if (merged.mergedPdfBytes && merged.mergedPdfBytes.byteLength > MAX_BATCH_PDF_BYTES) {
          throw new Error(
            `Combined batch PDF is ${(merged.mergedPdfBytes.byteLength / (1024 * 1024)).toFixed(1)} MB (limit 13.5 MB). Uncheck 1–2 questions and run in two smaller batches.`,
          );
        }
        if (merged.mergedBase64) {
          combinedBatchPdf = {
            fileName: `batch_${paper.subjectId}_${Date.now()}.pdf`,
            mimeType: 'application/pdf',
            base64Data: merged.mergedBase64,
          };
          pageRangesByQuestionId = merged.pageRangesByQuestionId;
        }
      }

      // 3. Call batch Gemini endpoint (1 single AI request!)
      setBusyMessage(
        `Evaluating all ${resolvedPerQuestion.length} questions in 1 single CA Craft AI request…`,
      );
      const batchInputs: BatchQuestionAnalysisInput[] = resolvedPerQuestion.map((item) => ({
        question: item.question,
        mode: item.attachments.length > 0 ? 'pdf' : 'typed',
        typedAnswer: item.typedText,
        pdfPageRangeLabel: pageRangesByQuestionId[item.question.id]?.label || '',
      }));

      const batchRes = await analyzeDescriptiveBatchWithGemini({
        user: communityUser,
        subjectName: paper.questions[0]?.subjectName || 'CA Final',
        combinedPdf: combinedBatchPdf,
        items: batchInputs,
      });

      const evalById = new Map<string, DescriptiveEvaluation>();
      for (const r of batchRes.results) {
        evalById.set(r.questionId, r.evaluation);
      }

      // 4. Sync AI evaluations back to each question's independent encrypted vault entry
      let vaultSyncedCount = 0;
      const vaultWarnings: string[] = [];

      if (syncQuestionWiseToVault && vaultKeyToUse) {
        for (let i = 0; i < resolvedPerQuestion.length; i++) {
          const item = resolvedPerQuestion[i];
          const evalObj = evalById.get(item.question.id);
          if (!evalObj) continue;

          try {
            if (item.existingVaultEntry && item.cameFromVault) {
              setBusyMessage(
                `Syncing AI report to Private Vault for ${item.question.questionRef || `Q${i + 1}`}…`,
              );
              await updateVaultEntryEvaluation({
                entry: item.existingVaultEntry,
                user: communityUser,
                vaultKey: vaultKeyToUse,
                evaluation: evalObj,
                evaluatedAt: batchRes.evaluatedAt,
              });
              vaultSyncedCount += 1;
            } else {
              // Newly attached or typed in this session -> save independently to Vault
              const totalAttBytes = item.attachments.reduce((acc, a) => acc + a.sizeBytes, 0);
              if (item.attachments.length > 0 && totalAttBytes > MAX_PDF_VAULT_BYTES) {
                vaultWarnings.push(
                  `${item.question.questionRef || item.question.title}: file exceeded 3.1 MB vault cap (AI report still shown in Studio).`,
                );
                continue;
              }
              setBusyMessage(
                `Saving ${item.question.questionRef || `Q${i + 1}`} & AI report to Private Vault…`,
              );
              await saveSubmissionToEncryptedVault({
                user: communityUser,
                vaultKey: vaultKeyToUse,
                question: item.question,
                mode: item.mode,
                typedAnswer: item.typedText,
                evaluation: evalObj,
                attachments: item.mode === 'typed' ? [] : item.attachments,
              });
              vaultSyncedCount += 1;
            }
          } catch (syncErr) {
            vaultWarnings.push(
              `${item.question.questionRef || item.question.title}: ${
                syncErr instanceof Error ? syncErr.message : 'vault sync failed'
              }`,
            );
          }
        }
      }

      const restoredAttachmentsByQ: Record<string, PreparedAnswerAttachment[]> = {};
      for (const item of resolvedPerQuestion) {
        if (item.attachments.length > 0) {
          restoredAttachmentsByQ[item.question.id] = item.attachments;
        }
      }

      onBatchResultsApplied({
        results: batchRes.results,
        evaluatedAt: batchRes.evaluatedAt,
        model: batchRes.model,
        usedFallbackModel: batchRes.usedFallbackModel,
        splitAttachmentsByQuestionId: restoredAttachmentsByQ,
      });

      if (vaultSyncedCount > 0) {
        await onVaultUpdated();
      }

      setSummary({
        results: batchRes.results
          .map((r) => {
            const q = questionMap.get(r.questionId);
            return q ? { question: q, evaluation: r.evaluation } : null;
          })
          .filter((x): x is { question: DescriptiveQuestion; evaluation: DescriptiveEvaluation } =>
            Boolean(x),
          ),
        model: batchRes.model,
        usedFallbackModel: batchRes.usedFallbackModel,
        vaultSyncedCount,
        vaultWarnings,
        modeLabel: 'Merged Question-Wise Batch Evaluation',
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Question-wise batch analysis failed. Please try again.',
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleQuestionWiseAnalyzeClick = () => {
    if (!communityUser) {
      setErrorMessage('Please sign in to run CA Craft AI batch evaluation.');
      return;
    }
    const selectedReady = paper.questions.filter(
      (q) => questionWiseSelectedIds.includes(q.id) && questionSourceStatus[q.id]?.ready,
    );
    if (selectedReady.length === 0) {
      setErrorMessage('Select at least one ready question to analyze.');
      return;
    }
    const needsVaultKey =
      syncQuestionWiseToVault ||
      selectedReady.some(
        (q) =>
          questionSourceStatus[q.id].kind === 'vault-file' ||
          questionSourceStatus[q.id].kind === 'vault-typed',
      );

    if (needsVaultKey && !activeVaultKey) {
      onRequestUnlockVault((unlockedKey) => {
        void executeQuestionWiseBatchAnalyze(unlockedKey);
      });
      return;
    }
    void executeQuestionWiseBatchAnalyze(activeVaultKey);
  };

  const totalSummaryAwarded = summary
    ? summary.results.reduce((acc, r) => acc + r.evaluation.awardedMarks, 0)
    : 0;
  const totalSummaryMax = summary
    ? summary.results.reduce((acc, r) => acc + r.evaluation.totalMarks, 0)
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Batch Analyze Paper & Smart PDF Split"
    >
      <div
        data-tour="batch-modal"
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-600 shrink-0" />
              <h2 className="text-base font-bold text-slate-900">
                Batch Analyze Paper &amp; Per-Question Vault
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Evaluate up to {MAX_BATCH_QUESTIONS} questions in <strong>1 single AI request</strong>{' '}
              (5× less quota). Each question&apos;s PDF &amp; report is saved independently under its
              own Question ID.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onStartBatchTour && (
              <button
                type="button"
                onClick={onStartBatchTour}
                disabled={Boolean(busyMessage)}
                aria-label="Replay batch analysis tour"
                title="Batch analysis walkthrough"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-40"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(busyMessage)}
              aria-label="Close batch modal"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div
          data-tour="batch-mode-tabs"
          className="px-5 pt-3 pb-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0"
        >
          <button
            type="button"
            data-tour="batch-tab-combined"
            disabled={Boolean(busyMessage)}
            onClick={() => {
              setActiveTab('combined');
              setErrorMessage(null);
              setVaultOnlySuccess(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'combined'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            Single Combined PDF (Split &amp; Save)
          </button>
          <button
            type="button"
            data-tour="batch-tab-questionwise"
            disabled={Boolean(busyMessage)}
            onClick={() => {
              setActiveTab('questionwise');
              setErrorMessage(null);
              setVaultOnlySuccess(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'questionwise'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <FileStack className="w-3.5 h-3.5" />
            Question-Wise Answers ({readyQuestionIds.length}/{paper.questions.length} ready)
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {busyMessage && (
            <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl flex items-center gap-2.5 text-xs font-medium text-sky-900">
              <Loader2 className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
              <span>{busyMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {vaultOnlySuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>{vaultOnlySuccess}</span>
            </div>
          )}

          {/* Batch Completion Summary */}
          {summary && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-emerald-900 uppercase tracking-wide">
                    {summary.modeLabel} Complete
                  </p>
                  <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {Number(totalSummaryAwarded.toFixed(1))} / {totalSummaryMax} Marks (
                    {totalSummaryMax > 0
                      ? Math.round((totalSummaryAwarded / totalSummaryMax) * 100)
                      : 0}
                    %)
                  </p>
                </div>
                <div className="text-right text-[11px] text-slate-600 space-y-0.5">
                  <p className="font-mono">
                    1 AI Request · {summary.usedFallbackModel ? 'Flash-Lite Fallback' : 'Primary Flash'}
                  </p>
                  {summary.vaultSyncedCount > 0 && (
                    <p className="text-emerald-800 font-medium">
                      {summary.vaultSyncedCount} independent entry
                      {summary.vaultSyncedCount === 1 ? '' : ' entries'} synced to Private Vault
                    </p>
                  )}
                </div>
              </div>

              {summary.usedFallbackModel && (
                <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg">
                  Primary Flash quota was temporarily busy, so this batch automatically completed
                  using Gemini Flash-Lite fallback.
                </p>
              )}

              {summary.vaultWarnings.length > 0 && (
                <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg">
                  Vault notes: {summary.vaultWarnings.join(' ')}
                </p>
              )}

              <div className="divide-y divide-emerald-200/70 bg-white border border-emerald-200 rounded-lg overflow-hidden">
                {summary.results.map(({ question, evaluation }) => (
                  <div
                    key={question.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-slate-900 mr-2">
                        {question.questionRef || 'Q'}
                      </span>
                      <span className="text-slate-700 truncate">{question.title}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono tabular-nums font-bold text-slate-900">
                        {evaluation.awardedMarks}/{evaluation.totalMarks}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToQuestionReport(question.id);
                          onClose();
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-md inline-flex items-center gap-1 cursor-pointer"
                      >
                        Report
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 1: SINGLE COMBINED PDF */}
          {activeTab === 'combined' && (
            <div data-tour="batch-combined-panel" className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    {combinedPdf ? combinedPdf.fileName : '1. Upload Combined Answer PDF (up to 13.5 MB)'}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {combinedPdf
                      ? `${combinedPdf.totalPages} page${combinedPdf.totalPages === 1 ? '' : 's'} detected · ${(
                          combinedPdf.bytes.byteLength /
                          (1024 * 1024)
                        ).toFixed(2)} MB`
                      : 'Upload one full test scan. Tell us which page(s) belong to each question — we split and store each question separately in your Private Vault.'}
                  </p>
                </div>
                <input
                  ref={combinedInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => void handleSelectCombinedPdf(e.target.files)}
                  className="hidden"
                />
                <div className="flex items-center gap-2 shrink-0">
                  {combinedPdf && (
                    <button
                      type="button"
                      onClick={handleAutoFillEvenly}
                      className="px-2.5 py-2 text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-sky-600" />
                      Auto-fill pages
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => combinedInputRef.current?.click()}
                    className="px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    {combinedPdf ? 'Change PDF' : 'Select Combined PDF'}
                  </button>
                </div>
              </div>

              {/* Per-Question Page Mapping Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">
                    2. Map PDF Page Numbers to Each Question
                  </p>
                  <span className="text-[11px] text-slate-500">
                    Format: <span className="font-mono">1-3</span> or <span className="font-mono">4, 6-7</span>
                  </span>
                </div>

                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  {paper.questions.map((q) => {
                    const checked = combinedSelectedIds.includes(q.id);
                    const rawRange = pageRangeInputs[q.id] || '';
                    const parsed =
                      combinedPdf && rawRange.trim()
                        ? parsePageRangeInput(rawRange, combinedPdf.totalPages)
                        : null;

                    return (
                      <div
                        key={q.id}
                        className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                          checked ? 'bg-white' : 'bg-slate-50/70 opacity-65'
                        }`}
                      >
                        <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCombinedQuestion(q.id)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                              <span className="font-mono">{q.questionRef || 'Q'}</span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono text-slate-600">{q.marks}M</span>
                            </div>
                            <p className="text-[11px] text-slate-600 truncate">{q.title}</p>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 shrink-0 sm:w-56 justify-end">
                          <span className="text-[11px] text-slate-500">Pages:</span>
                          <input
                            type="text"
                            disabled={!checked || !combinedPdf}
                            value={rawRange}
                            onChange={(e) =>
                              setPageRangeInputs((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder={combinedPdf ? `1-${Math.min(3, combinedPdf.totalPages)}` : '1-3'}
                            aria-label={`PDF pages for ${q.questionRef || q.title}`}
                            className={`w-28 px-2.5 py-1.5 text-xs font-mono border rounded-lg focus:outline-none ${
                              parsed && !parsed.valid
                                ? 'border-rose-400 bg-rose-50 text-rose-800'
                                : 'border-slate-300 bg-white focus:border-sky-500'
                            }`}
                          />
                          {parsed && parsed.valid && parsed.pages.length > 0 && (
                            <span className="text-[11px] font-mono text-emerald-700 w-10 text-right">
                              {parsed.pages.length}p
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveSplitToVault}
                  onChange={(e) => setSaveSplitToVault(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span>
                  <strong>Auto-split &amp; save each question independently to Private Vault</strong>{' '}
                  — opening any single question later (even from Random Mix or Chapter Filter) will
                  automatically find its split PDF &amp; AI report.
                </span>
              </label>
            </div>
          )}

          {/* TAB 2: QUESTION-WISE ANSWERS -> MERGE & BATCH */}
          {activeTab === 'questionwise' && (
            <div data-tour="batch-questionwise-panel" className="space-y-4">
              <input
                ref={inlinePdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => void handleInlineAttachPdfForQuestion(e.target.files)}
                className="hidden"
              />

              <p className="text-xs text-slate-600">
                Any question-wise PDFs, handwritten photos, or previously saved Private Vault PDFs
                will be <strong>automatically combined into 1 batch PDF</strong> in your browser and
                evaluated in <strong>1 single AI request</strong>. Each question&apos;s AI report is
                then saved back to its own independent Vault entry.
              </p>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                {paper.questions.map((q) => {
                  const st = questionSourceStatus[q.id];
                  const checked = st.ready && questionWiseSelectedIds.includes(q.id);

                  return (
                    <div
                      key={q.id}
                      className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                        st.ready ? 'bg-white' : 'bg-slate-50/70'
                      }`}
                    >
                      <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!st.ready}
                          checked={checked}
                          onChange={() => toggleQuestionWiseQuestion(q.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer disabled:opacity-40 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                            <span className="font-mono">{q.questionRef || 'Q'}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-slate-600">{q.marks}M</span>
                          </div>
                          <p className="text-[11px] text-slate-600 truncate">{q.title}</p>
                        </div>
                      </label>

                      <div className="flex items-center gap-2 shrink-0 justify-end">
                        {st.ready ? (
                          <span
                            className={`text-[11px] font-medium inline-flex items-center gap-1 px-2 py-1 rounded-md border ${
                              st.kind === 'vault-file' || st.kind === 'vault-typed'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-sky-50 border-sky-200 text-sky-800'
                            }`}
                          >
                            {st.kind === 'vault-file' || st.kind === 'vault-typed' ? (
                              <Lock className="w-3 h-3 shrink-0" />
                            ) : (
                              <FileText className="w-3 h-3 shrink-0" />
                            )}
                            <span className="max-w-[180px] truncate">{st.label}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              pendingInlineQuestionIdRef.current = q.id;
                              inlinePdfInputRef.current?.click();
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-300 hover:border-sky-500 text-slate-700 rounded-md inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileUp className="w-3 h-3" />
                            Attach PDF
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncQuestionWiseToVault}
                  onChange={(e) => setSyncQuestionWiseToVault(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span>
                  <strong>Auto-sync AI reports to Private Vault</strong> (updates existing Vault
                  entries in place without duplicating files, and saves newly attached question
                  answers independently).
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          data-tour="batch-footer-actions"
          className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0"
        >
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busyMessage)}
            className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer disabled:opacity-40"
          >
            Close
          </button>

          {activeTab === 'combined' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(busyMessage) || !combinedPdf || !communityUser}
                onClick={handleSplitAndSaveOnlyClick}
                className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 hover:border-emerald-500 text-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Scissors className="w-3.5 h-3.5 text-emerald-700" />
                Split &amp; Save to Vault Only
              </button>
              <button
                type="button"
                disabled={Boolean(busyMessage) || !combinedPdf || !communityUser}
                onClick={handleCombinedBatchAnalyzeClick}
                className="px-4 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white rounded-lg inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Analyze All ({combinedSelectedIds.length}) in 1 AI Call
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={Boolean(busyMessage) || readyQuestionIds.length === 0 || !communityUser}
              onClick={handleQuestionWiseAnalyzeClick}
              className="px-4 py-2 text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white rounded-lg inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Merge &amp; Analyze Selected (
              {
                paper.questions.filter(
                  (q) => questionWiseSelectedIds.includes(q.id) && questionSourceStatus[q.id]?.ready,
                ).length
              }
              ) in 1 AI Call
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
