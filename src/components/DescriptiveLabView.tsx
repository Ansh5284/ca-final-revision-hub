import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  FileImage,
  FilePlus2,
  FileText,
  FileUp,
  KeyRound,
  Loader2,
  Lock,
  PenTool,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { SEED_DESCRIPTIVE_QUESTIONS } from '../data/seedDescriptive';
import {
  analyzeDescriptiveAnswerWithGemini,
  decryptVaultEntryPayload,
  deleteEncryptedVaultEntry,
  listEncryptedVaultEntries,
  MAX_IMAGES_PER_QUESTION,
  MAX_PDF_VAULT_BYTES,
  prepareAnswerAttachments,
  saveSubmissionToEncryptedVault,
} from '../services/descriptiveService';
import type {
  DecryptedVaultPayload,
  DescriptiveAnswerMode,
  DescriptiveEvaluation,
  DescriptiveQuestion,
  EncryptedVaultEntryMeta,
  PreparedAnswerAttachment,
  SubjectId,
} from '../types/archive';
import type { SavedCalculationVariable } from '../utils/descriptiveCalc';
import {
  createInitialAnswerBlocks,
  insertTextAtCursor,
  serializeCanvasToText,
  updateTableCell,
  type AnswerCanvasBlock,
  type AnswerTableBlock,
} from '../utils/descriptiveCanvas';
import { DescriptiveCalculatorPanel } from './DescriptiveCalculatorPanel';
import {
  DescriptiveCanvasEditor,
  type ActiveCanvasTarget,
} from './DescriptiveCanvasEditor';
import { DescriptiveVaultPanel } from './DescriptiveVaultPanel';

interface DescriptiveLabViewProps {
  communityUser: User | null;
  authReady: boolean;
}

const SUBJECT_OPTIONS: Array<{ id: SubjectId; short: string; name: string }> = [
  { id: 'fr', short: 'FR', name: 'Financial Reporting' },
  { id: 'afm', short: 'AFM', name: 'Advanced Financial Management' },
  { id: 'audit', short: 'Audit', name: 'Advanced Audit' },
  { id: 'dt', short: 'DT', name: 'Direct Tax Laws & International Taxation' },
  { id: 'idt', short: 'IDT', name: 'Indirect Tax Laws (GST & Customs)' },
];

type SideDeckTab = 'tools' | 'vault';

export const DescriptiveLabView: React.FC<DescriptiveLabViewProps> = ({
  communityUser,
  authReady,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<'all' | SubjectId>('all');
  const [isCustomQuestion, setIsCustomQuestion] = useState(false);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(
    SEED_DESCRIPTIVE_QUESTIONS[0].id,
  );

  // Custom question inputs
  const [customSubjectId, setCustomSubjectId] = useState<SubjectId>('fr');
  const [customTitle, setCustomTitle] = useState('');
  const [customMarks, setCustomMarks] = useState(8);
  const [customPrompt, setCustomPrompt] = useState('');
  const [customHintsRaw, setCustomHintsRaw] = useState('');

  // Answer mode & canvas / attachments state
  const [answerMode, setAnswerMode] = useState<DescriptiveAnswerMode>('typed');
  const [canvasBlocks, setCanvasBlocks] = useState<AnswerCanvasBlock[]>(() =>
    createInitialAnswerBlocks(),
  );
  const [activeCanvasTarget, setActiveCanvasTarget] = useState<ActiveCanvasTarget | null>(null);
  const [savedVariables, setSavedVariables] = useState<SavedCalculationVariable[]>([]);

  const [pdfAttachment, setPdfAttachment] = useState<PreparedAnswerAttachment | null>(null);
  const [imageAttachments, setImageAttachments] = useState<PreparedAnswerAttachment[]>([]);
  const [filePrepError, setFilePrepError] = useState<string | null>(null);
  const [preparingFiles, setPreparingFiles] = useState(false);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Side deck tab
  const [sideTab, setSideTab] = useState<SideDeckTab>('tools');

  // AI evaluation state
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [activeEvaluation, setActiveEvaluation] = useState<DescriptiveEvaluation | null>(null);
  const [activeEvaluationTitle, setActiveEvaluationTitle] = useState<string>('');

  // Encrypted Vault state
  const [vaultEntries, setVaultEntries] = useState<EncryptedVaultEntryMeta[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, DecryptedVaultPayload>>({});
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(false);
  const [loadingVault, setLoadingVault] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);

  // Save-to-Vault modal / status
  const [savingToVault, setSavingToVault] = useState(false);
  const [vaultSaveNotice, setVaultSaveNotice] = useState<string | null>(null);
  const [passphraseModalOpen, setPassphraseModalOpen] = useState(false);
  const [modalPassphrase, setModalPassphrase] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const filteredQuestions = useMemo(() => {
    if (subjectFilter === 'all') return SEED_DESCRIPTIVE_QUESTIONS;
    return SEED_DESCRIPTIVE_QUESTIONS.filter((q) => q.subjectId === subjectFilter);
  }, [subjectFilter]);

  const activeQuestion: DescriptiveQuestion = useMemo(() => {
    if (isCustomQuestion) {
      const subj = SUBJECT_OPTIONS.find((s) => s.id === customSubjectId) || SUBJECT_OPTIONS[0];
      const hints = customHintsRaw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      return {
        id: `custom_${customSubjectId}`,
        subjectId: subj.id,
        subjectName: subj.name,
        chapter: 'Custom Practice Question',
        standardRef: '',
        marks: Math.max(1, Math.min(40, Number(customMarks) || 8)),
        recommendedMinutes: Math.max(4, Math.round((Number(customMarks) || 8) * 1.8)),
        title: customTitle.trim() || 'Custom Descriptive Question',
        prompt: customPrompt.trim(),
        expectedKeyPoints: hints,
        isCustom: true,
      };
    }
    return (
      SEED_DESCRIPTIVE_QUESTIONS.find((q) => q.id === selectedQuestionId) ||
      SEED_DESCRIPTIVE_QUESTIONS[0]
    );
  }, [
    isCustomQuestion,
    customSubjectId,
    customTitle,
    customMarks,
    customPrompt,
    customHintsRaw,
    selectedQuestionId,
  ]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      imageAttachments.forEach((img) => {
        if (img.previewUrl) URL.revokeObjectURL(img.previewUrl);
      });
    };
  }, [imageAttachments]);

  // Load owner's encrypted vault list once auth is ready
  const refreshVaultEntries = useCallback(async () => {
    if (!communityUser || !communityUser.emailVerified) {
      setVaultEntries([]);
      return;
    }
    setLoadingVault(true);
    setVaultError(null);
    try {
      const entries = await listEncryptedVaultEntries(communityUser);
      setVaultEntries(entries);
    } catch (err) {
      setVaultError(
        err instanceof Error ? err.message : 'Unable to load your encrypted vault records.',
      );
    } finally {
      setLoadingVault(false);
    }
  }, [communityUser]);

  useEffect(() => {
    if (authReady && communityUser) {
      void refreshVaultEntries();
    }
  }, [authReady, communityUser, refreshVaultEntries]);

  // Decrypt all loaded entries with passphrase
  const handleUnlockVault = async (passphrase: string) => {
    if (!communityUser) return;
    setVaultError(null);
    const nextDecrypted: Record<string, DecryptedVaultPayload> = {};
    let failedCount = 0;

    for (const entry of vaultEntries) {
      try {
        const payload = await decryptVaultEntryPayload({
          entry,
          user: communityUser,
          passphrase,
        });
        nextDecrypted[entry.id] = payload;
      } catch {
        failedCount++;
      }
    }

    if (vaultEntries.length > 0 && failedCount === vaultEntries.length) {
      setVaultError(
        'Passphrase did not match your saved encrypted records. Check your Vault Passphrase and try again.',
      );
      setIsVaultUnlocked(false);
      return;
    }

    setVaultPassphrase(passphrase);
    setDecryptedMap(nextDecrypted);
    setIsVaultUnlocked(true);
    if (failedCount > 0) {
      setVaultError(
        `${vaultEntries.length - failedCount} record(s) decrypted; ${failedCount} record(s) use a different passphrase.`,
      );
    }
  };

  const handleLockVault = () => {
    setVaultPassphrase('');
    setDecryptedMap({});
    setIsVaultUnlocked(false);
    setVaultError(null);
  };

  // Insert value from Calculator / Saved Variables into focused canvas paragraph or table cell
  const handleInsertValueToAnswer = (valueText: string) => {
    if (answerMode !== 'typed') {
      setAnswerMode('typed');
    }

    setCanvasBlocks((prev) => {
      if (activeCanvasTarget?.kind === 'cell') {
        return prev.map((block) => {
          if (block.id !== activeCanvasTarget.blockId || block.type !== 'table') return block;
          const existing =
            block.rows[activeCanvasTarget.rowIndex]?.[activeCanvasTarget.colIndex] || '';
          const nextCellVal = existing.trim() ? `${existing} ${valueText}` : valueText;
          return updateTableCell(
            block,
            activeCanvasTarget.rowIndex,
            activeCanvasTarget.colIndex,
            nextCellVal,
          );
        });
      }

      if (activeCanvasTarget?.kind === 'paragraph') {
        return prev.map((block) => {
          if (block.id !== activeCanvasTarget.blockId || block.type !== 'paragraph') return block;
          const { nextText, nextCursor } = insertTextAtCursor(
            block.text,
            valueText,
            activeCanvasTarget.selectionStart,
            activeCanvasTarget.selectionEnd,
          );
          setActiveCanvasTarget({
            kind: 'paragraph',
            blockId: block.id,
            selectionStart: nextCursor,
            selectionEnd: nextCursor,
          });
          return { ...block, text: nextText };
        });
      }

      if (activeCanvasTarget?.kind === 'heading') {
        return prev.map((block) => {
          if (block.id !== activeCanvasTarget.blockId || block.type !== 'heading') return block;
          return { ...block, text: block.text ? `${block.text} ${valueText}` : valueText };
        });
      }

      // Default: append into the last paragraph block
      const lastParagraphIdx = [...prev].reverse().findIndex((b) => b.type === 'paragraph');
      if (lastParagraphIdx >= 0) {
        const realIdx = prev.length - 1 - lastParagraphIdx;
        return prev.map((b, idx) =>
          idx === realIdx && b.type === 'paragraph'
            ? { ...b, text: b.text ? `${b.text} ${valueText}` : valueText }
            : b,
        );
      }

      return prev;
    });
  };

  const handleInsertTableToAnswer = (table: AnswerTableBlock) => {
    setAnswerMode('typed');
    setCanvasBlocks((prev) => [...prev, table]);
  };

  const handlePdfPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFilePrepError(null);
    setPreparingFiles(true);
    try {
      const prepared = await prepareAnswerAttachments('pdf', Array.from(files));
      setPdfAttachment(prepared[0] || null);
    } catch (err) {
      setFilePrepError(err instanceof Error ? err.message : 'Unable to load PDF.');
    } finally {
      setPreparingFiles(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const handleImagesPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFilePrepError(null);
    const remainingSlots = MAX_IMAGES_PER_QUESTION - imageAttachments.length;
    if (remainingSlots <= 0) {
      setFilePrepError(`Maximum ${MAX_IMAGES_PER_QUESTION} page images allowed per question.`);
      return;
    }
    const picked = Array.from(files).slice(0, remainingSlots);
    setPreparingFiles(true);
    try {
      const prepared = await prepareAnswerAttachments('images', picked);
      setImageAttachments((prev) => [...prev, ...prepared]);
    } catch (err) {
      setFilePrepError(err instanceof Error ? err.message : 'Unable to process selected images.');
    } finally {
      setPreparingFiles(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleRemoveImage = (id: string) => {
    setImageAttachments((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleAnalyzeAnswer = async () => {
    if (!communityUser) {
      setAnalyzeError('Please sign in with a verified Google account to analyze answers.');
      return;
    }
    if (isCustomQuestion && activeQuestion.prompt.length < 15) {
      setAnalyzeError('Please paste the full custom question prompt (at least 15 characters).');
      return;
    }

    const serializedTyped = serializeCanvasToText(canvasBlocks);
    if (answerMode === 'typed' && serializedTyped.length < 25) {
      setAnalyzeError(
        'Write your answer in the structured canvas (at least 25 characters) before running AI analysis.',
      );
      return;
    }
    if (answerMode === 'pdf' && !pdfAttachment) {
      setAnalyzeError('Please select a PDF answer file first.');
      return;
    }
    if (answerMode === 'images' && imageAttachments.length === 0) {
      setAnalyzeError('Please upload at least 1 handwritten page image first.');
      return;
    }

    setAnalyzing(true);
    setAnalyzeError(null);
    setVaultSaveNotice(null);
    try {
      const result = await analyzeDescriptiveAnswerWithGemini({
        user: communityUser,
        question: activeQuestion,
        mode: answerMode,
        typedAnswer: answerMode === 'typed' ? serializedTyped : undefined,
        attachments:
          answerMode === 'pdf'
            ? pdfAttachment
              ? [pdfAttachment]
              : []
            : answerMode === 'images'
              ? imageAttachments
              : [],
      });
      setActiveEvaluation(result.evaluation);
      setActiveEvaluationTitle(activeQuestion.title);
      setSideTab('vault');
    } catch (err) {
      setAnalyzeError(
        err instanceof Error ? err.message : 'AI descriptive analysis failed. Please try again.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const executeEncryptedVaultSave = async (passphraseToUse: string) => {
    if (!communityUser) {
      setVaultError('Sign in with a verified Google account to save to your encrypted vault.');
      return;
    }
    const serializedTyped = serializeCanvasToText(canvasBlocks);
    if (answerMode === 'typed' && serializedTyped.length < 10) {
      setAnalyzeError('Write your answer in the canvas before saving to your encrypted vault.');
      return;
    }
    if (answerMode === 'pdf' && !pdfAttachment) {
      setAnalyzeError('Select a PDF file before saving to your encrypted vault.');
      return;
    }
    if (answerMode === 'images' && imageAttachments.length === 0) {
      setAnalyzeError('Select at least 1 handwritten page image before saving to your encrypted vault.');
      return;
    }

    setSavingToVault(true);
    setAnalyzeError(null);
    setVaultSaveNotice(null);
    setModalError(null);
    try {
      const { entry, payload } = await saveSubmissionToEncryptedVault({
        user: communityUser,
        passphrase: passphraseToUse,
        question: activeQuestion,
        mode: answerMode,
        typedAnswer: answerMode === 'typed' ? serializedTyped : undefined,
        canvasBlocks: answerMode === 'typed' ? canvasBlocks : undefined,
        savedVariables,
        evaluation: activeEvaluation || undefined,
        attachments:
          answerMode === 'pdf'
            ? pdfAttachment
              ? [pdfAttachment]
              : []
            : answerMode === 'images'
              ? imageAttachments
              : [],
      });

      setVaultPassphrase(passphraseToUse);
      setIsVaultUnlocked(true);
      setVaultEntries((prev) => [entry, ...prev]);
      setDecryptedMap((prev) => ({ ...prev, [entry.id]: payload }));
      setPassphraseModalOpen(false);
      setModalPassphrase('');
      setSideTab('vault');
      setVaultSaveNotice(
        'Encrypted locally with AES-256-GCM and saved to your private vault. Only your email + Vault Passphrase can decrypt it.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save encrypted submission.';
      if (passphraseModalOpen) {
        setModalError(msg);
      } else {
        setAnalyzeError(msg);
      }
    } finally {
      setSavingToVault(false);
    }
  };

  const handleClickSaveToVault = () => {
    if (isVaultUnlocked && vaultPassphrase.length >= 6) {
      void executeEncryptedVaultSave(vaultPassphrase);
    } else {
      setModalError(null);
      setPassphraseModalOpen(true);
    }
  };

  const handleSelectDecryptedEntry = (
    _entry: EncryptedVaultEntryMeta,
    payload: DecryptedVaultPayload,
  ) => {
    if (payload.evaluation) {
      setActiveEvaluation(payload.evaluation);
      setActiveEvaluationTitle(payload.questionTitle);
    }
    if (payload.mode === 'typed' && Array.isArray(payload.canvasBlocks) && payload.canvasBlocks.length > 0) {
      setCanvasBlocks(payload.canvasBlocks as unknown as AnswerCanvasBlock[]);
      setAnswerMode('typed');
    }
    if (Array.isArray(payload.savedVariables)) {
      setSavedVariables(payload.savedVariables);
    }
  };

  const handleDeleteVaultEntry = async (entryId: string) => {
    if (!communityUser) return;
    try {
      await deleteEncryptedVaultEntry(entryId, communityUser);
      setVaultEntries((prev) => prev.filter((e) => e.id !== entryId));
      setDecryptedMap((prev) => {
        const copy = { ...prev };
        delete copy[entryId];
        return copy;
      });
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Could not delete encrypted record.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <PenTool className="w-4 h-4" />
            <span>Descriptive Answer Analysis Lab</span>
            <span className="text-slate-300">·</span>
            <span className="text-emerald-700 inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Zero-Knowledge Encrypted Vault
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Write, Calculate & Analyze CA Final Descriptive Answers
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl">
            Draft structured answers with tables, reusable calculation variables, and PVF/PVAF utilities—or upload handwritten PDFs and page photos question-wise for AI step-marking and private encrypted storage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsCustomQuestion(false);
              setAnalyzeError(null);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              !isCustomQuestion
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Practice Questions
          </button>
          <button
            type="button"
            onClick={() => {
              setIsCustomQuestion(true);
              setAnalyzeError(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              isCustomQuestion
                ? 'bg-indigo-700 text-white border-indigo-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Custom Question
          </button>
        </div>
      </div>

      {/* Question Selector Strip (when using Practice Questions) */}
      {!isCustomQuestion && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSubjectFilter('all')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  subjectFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All Papers
              </button>
              {SUBJECT_OPTIONS.map((subj) => (
                <button
                  key={subj.id}
                  type="button"
                  onClick={() => setSubjectFilter(subj.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    subjectFilter === subj.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {subj.short}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500">
              {filteredQuestions.length}{' '}
              {filteredQuestions.length === 1 ? 'question' : 'questions'} available
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredQuestions.map((q) => {
              const isSelected = q.id === activeQuestion.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setSelectedQuestionId(q.id);
                    setAnalyzeError(null);
                    setVaultSaveNotice(null);
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-200'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 mb-1">
                    <span className="uppercase text-indigo-700">{q.subjectId}</span>
                    <span className="font-mono tabular-nums">
                      {q.marks} Marks · {q.recommendedMinutes} min
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 line-clamp-2">{q.title}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Two-Zone Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT ZONE (7 cols): Question Prompt + Answer Mode + Canvas/Uploader + Actions */}
        <div className="xl:col-span-7 space-y-4">
          {/* Question Card (built-in or custom) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            {isCustomQuestion ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Paste Your Question (ICAI RTP / MTP / Past Paper)
                  </h3>
                  <span className="text-xs text-slate-500">Question-wise evaluation</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Paper</label>
                    <select
                      value={customSubjectId}
                      onChange={(e) => setCustomSubjectId(e.target.value as SubjectId)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                    >
                      {SUBJECT_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.short} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Question Title
                    </label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="e.g., Q2(a) — Nov 2025 MTP"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Max Marks
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      value={customMarks}
                      onChange={(e) => setCustomMarks(Number(e.target.value) || 8)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Full Question Text
                  </label>
                  <textarea
                    rows={4}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="Paste the complete case scenario and requirement here..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Optional ICAI Suggested Key Points (one per line — improves marking accuracy)
                  </label>
                  <textarea
                    rows={2}
                    value={customHintsRaw}
                    onChange={(e) => setCustomHintsRaw(e.target.value)}
                    placeholder="Optional: paste key figures or suggested answer checkpoints..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-indigo-800">
                    {activeQuestion.subjectName} · {activeQuestion.chapter}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-700">
                    {activeQuestion.marks} Marks · Target {activeQuestion.recommendedMinutes} mins
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{activeQuestion.title}</h3>
                <p className="text-sm text-slate-700 leading-relaxed">{activeQuestion.prompt}</p>
              </>
            )}
          </div>

          {/* Answer Input Mode Switcher */}
          <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAnswerMode('typed');
                setFilePrepError(null);
              }}
              className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                answerMode === 'typed'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              Typed Answer Canvas
            </button>
            <button
              type="button"
              onClick={() => {
                setAnswerMode('pdf');
                setFilePrepError(null);
              }}
              className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                answerMode === 'pdf'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              Upload PDF Answer
            </button>
            <button
              type="button"
              onClick={() => {
                setAnswerMode('images');
                setFilePrepError(null);
              }}
              className={`flex-1 min-w-[155px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                answerMode === 'images'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileImage className="w-3.5 h-3.5" />
              Handwritten Images (1–6)
            </button>
          </div>

          {/* Active Answer Input Surface */}
          {answerMode === 'typed' && (
            <DescriptiveCanvasEditor
              blocks={canvasBlocks}
              onChangeBlocks={setCanvasBlocks}
              activeTarget={activeCanvasTarget}
              onChangeActiveTarget={setActiveCanvasTarget}
            />
          )}

          {answerMode === 'pdf' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => void handlePdfPick(e.target.files)}
              />

              {!pdfAttachment ? (
                <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center space-y-3 bg-slate-50/50">
                  <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center mx-auto">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-900">
                      Upload Your Handwritten or Scanned Answer PDF
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Up to 7.5 MB for AI analysis · PDFs under 3 MB can also be end-to-end encrypted and stored in your private free-tier vault.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={preparingFiles}
                    onClick={() => pdfInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    {preparingFiles ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    Choose PDF File
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {pdfAttachment.fileName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {(pdfAttachment.sizeBytes / 1024).toFixed(0)} KB ·{' '}
                        {pdfAttachment.sizeBytes <= MAX_PDF_VAULT_BYTES
                          ? 'Eligible for encrypted vault storage'
                          : 'AI analysis ready (over 3 MB vault cap)'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPdfAttachment(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              )}
            </div>
          )}

          {answerMode === 'images' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => void handleImagesPick(e.target.files)}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Handwritten Answer Sheet Pages ({imageAttachments.length} /{' '}
                    {MAX_IMAGES_PER_QUESTION})
                  </h4>
                  <p className="text-xs text-slate-500">
                    Photos are automatically optimized in-browser for crisp handwriting recognition & encrypted vault storage.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={preparingFiles || imageAttachments.length >= MAX_IMAGES_PER_QUESTION}
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  {preparingFiles ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  Add Page Photos
                </button>
              </div>

              {imageAttachments.length === 0 ? (
                <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500 bg-slate-50/50">
                  Snap or select 1 to 6 clear photos of your handwritten answer pages for this question.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {imageAttachments.map((img, idx) => (
                    <div
                      key={img.id}
                      className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
                    >
                      <div className="aspect-[3/4] bg-slate-100 overflow-hidden relative">
                        {img.previewUrl && (
                          <img
                            src={img.previewUrl}
                            alt={`Page ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        )}
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-900/80 text-white text-[11px] font-mono font-semibold">
                          Page {idx + 1}
                        </span>
                      </div>
                      <div className="px-2.5 py-2 flex items-center justify-between gap-1 text-[11px] text-slate-600 bg-white border-t border-slate-200">
                        <span className="font-mono tabular-nums">
                          {Math.max(1, Math.round(img.sizeBytes / 1024))} KB
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(img.id)}
                          aria-label={`Remove page ${idx + 1}`}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Error / Success Alerts */}
          {(filePrepError || analyzeError) && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{filePrepError || analyzeError}</span>
            </div>
          )}

          {vaultSaveNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{vaultSaveNotice}</span>
            </div>
          )}

          {/* Primary Action Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              AI evaluates conceptual accuracy in your own words · Vault encrypts before saving
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingToVault || analyzing}
                onClick={handleClickSaveToVault}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-900 text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {savingToVault ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                Encrypt & Save to Vault
              </button>

              <button
                type="button"
                disabled={analyzing || savingToVault}
                onClick={() => void handleAnalyzeAnswer()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {analyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {analyzing ? 'Analyzing Script…' : 'Analyze Answer with AI'}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT ZONE (5 cols): Sticky Exam Utilities & Encrypted Vault Deck */}
        <div className="xl:col-span-5 space-y-3 xl:sticky xl:top-20">
          <div className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSideTab('tools')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                sideTab === 'tools'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              Calculator & Vars ({savedVariables.length})
            </button>
            <button
              type="button"
              onClick={() => setSideTab('vault')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                sideTab === 'vault'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Report & Vault ({vaultEntries.length})
            </button>
          </div>

          {sideTab === 'tools' ? (
            <DescriptiveCalculatorPanel
              variables={savedVariables}
              onSaveVariable={(v) => setSavedVariables((prev) => [v, ...prev])}
              onDeleteVariable={(id) =>
                setSavedVariables((prev) => prev.filter((item) => item.id !== id))
              }
              onInsertValueToAnswer={handleInsertValueToAnswer}
              onInsertTableToAnswer={handleInsertTableToAnswer}
            />
          ) : (
            <DescriptiveVaultPanel
              user={communityUser}
              activeEvaluation={activeEvaluation}
              activeEvaluationTitle={activeEvaluationTitle}
              vaultEntries={vaultEntries}
              decryptedMap={decryptedMap}
              vaultPassphrase={vaultPassphrase}
              isVaultUnlocked={isVaultUnlocked}
              isLoadingVault={loadingVault}
              vaultError={vaultError}
              onUnlockVault={handleUnlockVault}
              onLockVault={handleLockVault}
              onSelectDecryptedEntry={handleSelectDecryptedEntry}
              onDeleteVaultEntry={handleDeleteVaultEntry}
            />
          )}
        </div>
      </div>

      {/* Vault Passphrase Modal for First-Time Save */}
      {passphraseModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  Set Your Private Vault Passphrase
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Files and answers are encrypted in your browser with AES-256-GCM bound to{' '}
                  <span className="font-mono text-slate-800">{communityUser?.email}</span>. Remember this passphrase—neither the site admin nor the server can recover or view encrypted files without it.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Vault Passphrase (minimum 6 characters)
              </label>
              <input
                type="password"
                value={modalPassphrase}
                onChange={(e) => {
                  setModalPassphrase(e.target.value);
                  setModalError(null);
                }}
                placeholder="Enter a memorable passphrase"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {modalError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {modalError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPassphraseModalOpen(false);
                  setModalError(null);
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingToVault || modalPassphrase.trim().length < 6}
                onClick={() => void executeEncryptedVaultSave(modalPassphrase.trim())}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              >
                {savingToVault ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                Encrypt & Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
