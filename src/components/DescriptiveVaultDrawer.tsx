import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { SUBJECTS } from '../config/driveConfig';
import type {
  DecryptedVaultPayload,
  DescriptiveEvaluation,
  DescriptiveQuestion,
  DescriptiveTestPaper,
  EncryptedVaultEntryMeta,
  PreparedAnswerAttachment,
  SubjectId,
} from '../types/archive';
import {
  decryptVaultEntryAttachments,
  decryptVaultEntryPayload,
  deleteEncryptedVaultEntry,
} from '../services/descriptiveService';
import { groupVaultEntriesByDate } from '../utils/descriptiveDashboard';
import { buildPreparedAttachmentsFromDecrypted } from '../utils/descriptiveVaultHydration';
import { formatIsoDateReadable } from '../utils/quizCalendar';
import { validateVaultPassphrase } from '../utils/vaultCrypto';

interface DescriptiveVaultDrawerProps {
  isOpen: boolean;
  initialTab: 'report' | 'vault';
  onClose: () => void;
  communityUser: User | null;
  activeQuestion: DescriptiveQuestion | null;
  evaluation: DescriptiveEvaluation | null;
  evaluatedAt: string | null;
  vaultEntries: EncryptedVaultEntryMeta[];
  allTests?: DescriptiveTestPaper[];
  defaultSubjectFilter?: SubjectId | 'all';
  decryptedPayloadsById?: Record<string, DecryptedVaultPayload>;
  isLoadingVault: boolean;
  activeVaultKey: CryptoKey | null;
  onRequestUnlockVault: () => void;
  onRefreshVault: () => Promise<void>;
  onLoadDecryptedIntoStudio: (
    payload: DecryptedVaultPayload,
    restoredAttachments: PreparedAnswerAttachment[],
    entry: EncryptedVaultEntryMeta,
  ) => void;
  onAnalyzeDecryptedInStudio?: (
    payload: DecryptedVaultPayload,
    restoredAttachments: PreparedAnswerAttachment[],
    entry: EncryptedVaultEntryMeta,
  ) => void;
  onReattemptQuestionFresh?: (payload: DecryptedVaultPayload) => void;
}

export const DescriptiveVaultDrawer: React.FC<DescriptiveVaultDrawerProps> = ({
  isOpen,
  initialTab,
  onClose,
  communityUser,
  activeQuestion,
  evaluation,
  evaluatedAt,
  vaultEntries,
  allTests = [],
  defaultSubjectFilter = 'all',
  decryptedPayloadsById,
  isLoadingVault,
  activeVaultKey,
  onRequestUnlockVault,
  onRefreshVault,
  onLoadDecryptedIntoStudio,
  onAnalyzeDecryptedInStudio,
  onReattemptQuestionFresh,
}) => {
  const [tab, setTab] = useState<'report' | 'vault'>(initialTab);
  const [localDecryptedMap, setLocalDecryptedMap] = useState<Record<string, DecryptedVaultPayload>>(
    {},
  );
  const [failedAutoIds, setFailedAutoIds] = useState<Record<string, boolean>>({});
  const [decryptingId, setDecryptingId] = useState<string | null>(null);
  const [loadingStudioId, setLoadingStudioId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [showSuggestedSolution, setShowSuggestedSolution] = useState(false);

  // Organized Vault Filters & Date-Group Accordions
  const [subjectFilter, setSubjectFilter] = useState<SubjectId | 'all'>(defaultSubjectFilter);
  const [statusFilter, setStatusFilter] = useState<'all' | 'saved_pending' | 'evaluated'>('all');
  const [vaultSearch, setVaultSearch] = useState('');
  const [expandedDateKeys, setExpandedDateKeys] = useState<Record<string, boolean>>({});

  // Optional legacy passkey support ONLY for older pre-migration AES-256-GCM-PBKDF2 entries
  const [legacyPassEntryId, setLegacyPassEntryId] = useState<string | null>(null);
  const [legacyPassInput, setLegacyPassInput] = useState('');
  const [legacyPassByEntryId, setLegacyPassByEntryId] = useState<Record<string, string>>({});

  // Decrypted attachment viewer modal state
  const [viewingFiles, setViewingFiles] = useState<{
    title: string;
    items: Array<{ fileName: string; mimeType: string; url: string }>;
  } | null>(null);

  const decryptedMap = useMemo(
    () => ({ ...(decryptedPayloadsById || {}), ...localDecryptedMap }),
    [decryptedPayloadsById, localDecryptedMap],
  );

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setSubjectFilter(defaultSubjectFilter);
    }
  }, [isOpen, initialTab, defaultSubjectFilter]);

  // Automatically decrypt any remaining account-key vault entries when drawer opens on Vault tab
  useEffect(() => {
    if (!isOpen || tab !== 'vault' || !communityUser || !activeVaultKey) return;
    let cancelled = false;

    const autoEntries = vaultEntries.filter(
      (entry) =>
        entry.encryptionAlgo === 'AES-256-GCM-WRAPPED' &&
        !decryptedMap[entry.id] &&
        !failedAutoIds[entry.id],
    );
    if (autoEntries.length === 0) return;

    void (async () => {
      for (const entry of autoEntries) {
        if (cancelled) break;
        try {
          const payload = await decryptVaultEntryPayload({
            entry,
            user: communityUser,
            vaultKey: activeVaultKey,
          });
          if (!cancelled) {
            setLocalDecryptedMap((prev) => ({ ...prev, [entry.id]: payload }));
          }
        } catch {
          if (!cancelled) {
            setFailedAutoIds((prev) => ({ ...prev, [entry.id]: true }));
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, tab, communityUser, activeVaultKey, vaultEntries, decryptedMap, failedAutoIds]);

  // Clean up decrypted object URLs when closing viewer
  useEffect(() => {
    return () => {
      if (viewingFiles) {
        viewingFiles.items.forEach((it) => URL.revokeObjectURL(it.url));
      }
    };
  }, [viewingFiles]);

  const dateGroups = useMemo(
    () =>
      groupVaultEntriesByDate({
        entries: vaultEntries,
        decryptedPayloadsById: decryptedMap,
        allTests,
        subjectFilter,
        statusFilter,
        searchQuery: vaultSearch,
      }),
    [vaultEntries, decryptedMap, allTests, subjectFilter, statusFilter, vaultSearch],
  );

  // Auto-expand the newest date group whenever groups change
  const firstGroupKey = dateGroups[0]?.dateKey || '';
  useEffect(() => {
    if (firstGroupKey && expandedDateKeys[firstGroupKey] === undefined) {
      setExpandedDateKeys((prev) => ({ ...prev, [firstGroupKey]: true }));
    }
  }, [firstGroupKey, expandedDateKeys]);

  const totalPendingInSubject = useMemo(
    () =>
      vaultEntries.filter(
        (e) =>
          (subjectFilter === 'all' || e.subjectId === subjectFilter) &&
          !decryptedMap[e.id]?.evaluation,
      ).length,
    [vaultEntries, subjectFilter, decryptedMap],
  );

  const totalEvaluatedInSubject = useMemo(
    () =>
      vaultEntries.filter(
        (e) =>
          (subjectFilter === 'all' || e.subjectId === subjectFilter) &&
          Boolean(decryptedMap[e.id]?.evaluation),
      ).length,
    [vaultEntries, subjectFilter, decryptedMap],
  );

  if (!isOpen) return null;

  const isUnlocked = Boolean(activeVaultKey);

  const handleDecryptEntry = async (
    entry: EncryptedVaultEntryMeta,
    overrideLegacyPassphrase?: string,
  ) => {
    if (!communityUser) return;
    if (entry.encryptionAlgo === 'AES-256-GCM-WRAPPED' && !activeVaultKey) {
      onRequestUnlockVault();
      return;
    }

    setDecryptingId(entry.id);
    setVaultError(null);
    try {
      const legacyPass = overrideLegacyPassphrase || legacyPassByEntryId[entry.id];
      const payload = await decryptVaultEntryPayload({
        entry,
        user: communityUser,
        vaultKey: activeVaultKey,
        legacyPassphrase: legacyPass,
      });
      setLocalDecryptedMap((prev) => ({ ...prev, [entry.id]: payload }));
      if (legacyPass) {
        setLegacyPassByEntryId((prev) => ({ ...prev, [entry.id]: legacyPass }));
      }
      setLegacyPassEntryId(null);
      setLegacyPassInput('');
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : 'Could not decrypt this entry with your active vault key.',
      );
    } finally {
      setDecryptingId(null);
    }
  };

  const handleViewAttachments = async (entry: EncryptedVaultEntryMeta) => {
    if (!communityUser) return;
    if (entry.encryptionAlgo === 'AES-256-GCM-WRAPPED' && !activeVaultKey) {
      onRequestUnlockVault();
      return;
    }

    setDecryptingId(entry.id);
    setVaultError(null);
    try {
      const legacyPass = legacyPassByEntryId[entry.id];
      let payload = decryptedMap[entry.id];
      if (!payload) {
        payload = await decryptVaultEntryPayload({
          entry,
          user: communityUser,
          vaultKey: activeVaultKey,
          legacyPassphrase: legacyPass,
        });
        setLocalDecryptedMap((prev) => ({ ...prev, [entry.id]: payload }));
      }
      const decryptedFiles = await decryptVaultEntryAttachments({
        entry,
        payload,
        user: communityUser,
        vaultKey: activeVaultKey,
        legacyPassphrase: legacyPass,
      });
      const items = decryptedFiles.map((f) => ({
        fileName: f.fileName,
        mimeType: f.mimeType,
        url: URL.createObjectURL(new Blob([f.bytes.slice().buffer], { type: f.mimeType })),
      }));
      setViewingFiles({ title: payload.questionTitle, items });
    } catch (err) {
      setVaultError(
        err instanceof Error ? err.message : 'Unable to decrypt attached files for this entry.',
      );
    } finally {
      setDecryptingId(null);
    }
  };

  const handleOpenInStudio = async (
    entry: EncryptedVaultEntryMeta,
    dec: DecryptedVaultPayload,
    autoAnalyze: boolean,
  ) => {
    if (!communityUser) return;
    const hasFiles = dec.attachmentsMeta.length > 0;
    if (hasFiles && entry.encryptionAlgo === 'AES-256-GCM-WRAPPED' && !activeVaultKey) {
      onRequestUnlockVault();
      return;
    }

    setLoadingStudioId(entry.id);
    setVaultError(null);
    try {
      let restoredAttachments: PreparedAnswerAttachment[] = [];
      if (hasFiles) {
        const legacyPass = legacyPassByEntryId[entry.id];
        const decryptedFiles = await decryptVaultEntryAttachments({
          entry,
          payload: dec,
          user: communityUser,
          vaultKey: activeVaultKey,
          legacyPassphrase: legacyPass,
        });
        restoredAttachments = buildPreparedAttachmentsFromDecrypted(decryptedFiles, entry.id, {
          savedAtIso: dec.savedAt,
          createObjectUrl: (blob) => URL.createObjectURL(blob),
        });
      }

      if (autoAnalyze && onAnalyzeDecryptedInStudio) {
        onAnalyzeDecryptedInStudio(dec, restoredAttachments, entry);
      } else {
        onLoadDecryptedIntoStudio(dec, restoredAttachments, entry);
      }
      onClose();
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : 'Unable to load the saved PDF/files from your encrypted vault.',
      );
    } finally {
      setLoadingStudioId(null);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!communityUser) return;
    setDeletingId(entryId);
    setVaultError(null);
    try {
      await deleteEncryptedVaultEntry(entryId, communityUser);
      setLocalDecryptedMap((prev) => {
        const next = { ...prev };
        delete next[entryId];
        return next;
      });
      await onRefreshVault();
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Could not delete entry.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-label="CA Craft AI Report and Private Encrypted Vault"
        className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col border-l border-slate-200"
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('report')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                tab === 'report' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              CA Craft Report
            </button>
            <button
              type="button"
              onClick={() => setTab('vault')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                tab === 'vault' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              Encrypted Vault ({vaultEntries.length})
            </button>
          </div>

          <button
            type="button"
            aria-label="Close drawer"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'report' ? (
            <>
              {!evaluation ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">
                    No AI evaluation yet for this page
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Write your answer on the canvas or upload your handwritten PDF / photos, then
                    click Analyze with Craft AI for step-by-step scoring.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Score Summary */}
                  <div className="flex items-baseline justify-between pb-4 border-b border-slate-200">
                    <div>
                      <p className="text-xs text-slate-500">
                        AI Assessment
                        {evaluatedAt ? ` · ${new Date(evaluatedAt).toLocaleTimeString()}` : ''}
                      </p>
                      <h3 className="text-base font-bold text-slate-900 mt-0.5">
                        {activeQuestion?.questionRef || 'Answer Evaluation'}
                      </h3>
                    </div>
                    <div className="text-right">
                      <span className="font-mono tabular-nums text-2xl font-bold text-slate-900">
                        {evaluation.awardedMarks}
                      </span>
                      <span className="font-mono tabular-nums text-sm text-slate-500">
                        {' '}
                        / {evaluation.totalMarks}
                      </span>
                    </div>
                  </div>

                  {/* Overall Verdict */}
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-slate-700">Examiner Verdict</h4>
                    <p className="text-sm leading-relaxed text-slate-800">
                      {evaluation.overallSummary}
                    </p>
                  </div>

                  {/* Step-Wise Rubric Breakdown */}
                  {evaluation.rubric.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-slate-700">Step-Wise Marking</h4>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                        {evaluation.rubric.map((item, idx) => (
                          <div key={idx} className="p-3 bg-white space-y-1">
                            <div className="flex items-start justify-between gap-3">
                              <span className="text-xs font-semibold text-slate-900">
                                {item.criterion}
                              </span>
                              <span className="font-mono tabular-nums text-xs font-bold shrink-0 text-slate-800">
                                {item.awardedMarks} / {item.maxMarks}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">{item.comment}</p>
                            <div className="text-[11px] font-medium flex items-center gap-1">
                              {item.status === 'met' ? (
                                <span className="text-emerald-700 inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> Met
                                </span>
                              ) : item.status === 'partial' ? (
                                <span className="text-amber-700 inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" /> Partial credit
                                </span>
                              ) : (
                                <span className="text-rose-700 inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" /> Missed
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Presentation Feedback */}
                  {evaluation.presentationFeedback && (
                    <div className="space-y-1.5 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                      <h4 className="text-xs font-semibold text-slate-800">
                        CA Craft Presentation &amp; Working Notes Feedback
                      </h4>
                      <p className="text-xs leading-relaxed text-slate-700">
                        {evaluation.presentationFeedback}
                      </p>
                    </div>
                  )}

                  {/* Missing Concepts & Traps */}
                  {evaluation.missingConcepts && evaluation.missingConcepts.length > 0 && (
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-slate-700">
                        Concepts, Carve-outs or Traps Missed
                      </h4>
                      <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                        {evaluation.missingConcepts.map((mc, idx) => (
                          <li key={idx}>{mc}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Model Approach */}
                  {evaluation.icaiSuggestedApproach && (
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-slate-700">
                        Suggested Approach
                      </h4>
                      <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                        {evaluation.icaiSuggestedApproach}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Reference Suggested Solution from JSON */}
              {activeQuestion?.suggestedAnswer && (
                <div className="border-t border-slate-200 pt-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowSuggestedSolution((s) => !s)}
                    className="w-full flex items-center justify-between py-2 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <BookOpen className="w-3.5 h-3.5 text-sky-700" />
                      Suggested Answer &amp; Working Notes
                    </span>
                    {showSuggestedSolution ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showSuggestedSolution && (
                    <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
                      {activeQuestion.suggestedAnswer.applicable_provisions?.length > 0 && (
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-900">Applicable Provisions</p>
                          <ul className="list-disc pl-4 space-y-1">
                            {activeQuestion.suggestedAnswer.applicable_provisions.map((p, i) => (
                              <li key={i}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {activeQuestion.suggestedAnswer.working_notes?.length > 0 && (
                        <div className="space-y-2">
                          <p className="font-semibold text-slate-900">Working Notes</p>
                          {activeQuestion.suggestedAnswer.working_notes.map((wn, i) => (
                            <div
                              key={i}
                              className="p-2.5 bg-white border border-slate-200 rounded space-y-1"
                            >
                              <p className="font-semibold text-slate-900">
                                {wn.wn_no}: {wn.title}
                              </p>
                              <pre className="font-mono text-[11px] whitespace-pre-wrap text-slate-700">
                                {wn.calculation_and_table}
                              </pre>
                            </div>
                          ))}
                        </div>
                      )}
                      {activeQuestion.suggestedAnswer.main_solution && (
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-900">Main Solution</p>
                          <pre className="font-sans text-xs whitespace-pre-wrap leading-relaxed text-slate-800">
                            {activeQuestion.suggestedAnswer.main_solution}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Zero-Knowledge Organized Private Vault Tab (Grouped by Date + Subject & Status Filters) */
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    Zero-Knowledge AES-256-GCM Vault
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      isUnlocked ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {isUnlocked ? 'Auto-Unlocked' : 'Locked'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Grouped by test date so saved answers stay organized as your archive grows.
                </p>

                {!isUnlocked && (
                  <button
                    type="button"
                    onClick={onRequestUnlockVault}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-[#2563EB] text-white rounded-lg hover:bg-[#1D4ED8] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Confirm Password to Unlock Vault
                  </button>
                )}
              </div>

              {/* Filters: Subject + Status + Search */}
              {vaultEntries.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => setSubjectFilter('all')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                        subjectFilter === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All
                    </button>
                    {SUBJECTS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSubjectFilter(s.id)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                          subjectFilter === s.id
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {s.shortName}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg self-start">
                      {(
                        [
                          { id: 'all', label: `All (${totalPendingInSubject + totalEvaluatedInSubject})` },
                          { id: 'saved_pending', label: `Pending AI (${totalPendingInSubject})` },
                          { id: 'evaluated', label: `Evaluated (${totalEvaluatedInSubject})` },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setStatusFilter(opt.id)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                            statusFilter === opt.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative flex-1 min-w-0">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={vaultSearch}
                        onChange={(e) => setVaultSearch(e.target.value)}
                        placeholder="Search saved question..."
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {vaultError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
                  {vaultError}
                </div>
              )}

              {isLoadingVault ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading your encrypted entries...
                </div>
              ) : vaultEntries.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No saved vault records yet. Save answers or split PDFs from the Exam Studio to
                  back them up privately here.
                </p>
              ) : dateGroups.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No saved vault records match the selected subject or status filter.
                </p>
              ) : (
                <div className="space-y-3">
                  {dateGroups.map((group) => {
                    const isExpanded = Boolean(expandedDateKeys[group.dateKey]);
                    const readableDate =
                      group.dateKey === 'custom'
                        ? 'Custom Questions'
                        : formatIsoDateReadable(group.dateKey);

                    return (
                      <div
                        key={group.dateKey}
                        className="border border-slate-200 rounded-xl overflow-hidden bg-white"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDateKeys((prev) => ({
                              ...prev,
                              [group.dateKey]: !prev[group.dateKey],
                            }))
                          }
                          className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100/80 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Calendar className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                            <span className="text-xs font-bold text-slate-900">{readableDate}</span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              · {group.entries.length} saved
                              {group.evaluatedCount > 0 ? ` · ${group.evaluatedCount} graded` : ''}
                              {group.pendingCount > 0 ? ` · ${group.pendingCount} pending AI` : ''}
                            </span>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                        </button>

                        {isExpanded && (
                          <div className="divide-y divide-slate-100">
                            {group.entries.map((entry) => {
                              const dec = decryptedMap[entry.id];
                              const isBusy = decryptingId === entry.id || deletingId === entry.id;
                              const isLegacy = entry.encryptionAlgo === 'AES-256-GCM-PBKDF2';
                              const isFailedAuto = Boolean(failedAutoIds[entry.id]);

                              return (
                                <div key={entry.id} className="p-3.5 bg-white space-y-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-slate-900 truncate">
                                        {dec
                                          ? dec.questionTitle
                                          : `Encrypted ${entry.subjectId.toUpperCase()} Answer`}
                                      </p>
                                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                                        <span className="font-mono uppercase">{entry.subjectId}</span>
                                        <span>·</span>
                                        <span className="font-mono uppercase">{entry.mode}</span>
                                        {dec?.evaluation ? (
                                          <>
                                            <span>·</span>
                                            <span className="font-semibold text-emerald-700 font-mono tabular-nums inline-flex items-center gap-1">
                                              <CheckCircle2 className="w-3 h-3" />
                                              {dec.evaluation.awardedMarks}/
                                              {dec.evaluation.totalMarks}
                                            </span>
                                          </>
                                        ) : dec ? (
                                          <>
                                            <span>·</span>
                                            <span className="font-medium text-amber-700 inline-flex items-center gap-1">
                                              <Clock className="w-3 h-3" />
                                              Pending AI
                                            </span>
                                          </>
                                        ) : null}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      aria-label="Delete encrypted entry"
                                      disabled={isBusy}
                                      onClick={() => handleDeleteEntry(entry.id)}
                                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  {isFailedAuto && !dec && (
                                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                                      Encrypted with a previous vault key before a fresh key reset.
                                    </p>
                                  )}

                                  <div className="flex flex-wrap items-center gap-2">
                                    {!dec ? (
                                      isLegacy ? (
                                        legacyPassEntryId === entry.id ? (
                                          <form
                                            onSubmit={(e) => {
                                              e.preventDefault();
                                              const err = validateVaultPassphrase(legacyPassInput);
                                              if (err) {
                                                setVaultError(err);
                                                return;
                                              }
                                              void handleDecryptEntry(entry, legacyPassInput);
                                            }}
                                            className="flex items-center gap-2 w-full"
                                          >
                                            <input
                                              type="password"
                                              autoFocus
                                              value={legacyPassInput}
                                              onChange={(e) => setLegacyPassInput(e.target.value)}
                                              placeholder="Enter old manual passkey"
                                              className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-sky-500"
                                            />
                                            <button
                                              type="submit"
                                              disabled={isBusy}
                                              className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer"
                                            >
                                              Open
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setLegacyPassEntryId(null);
                                                setLegacyPassInput('');
                                              }}
                                              className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                                            >
                                              Cancel
                                            </button>
                                          </form>
                                        ) : (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => {
                                              setVaultError(null);
                                              setLegacyPassEntryId(entry.id);
                                              setLegacyPassInput('');
                                            }}
                                            className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            <KeyRound className="w-3 h-3" />
                                            Unlock Legacy Entry
                                          </button>
                                        )
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleDecryptEntry(entry)}
                                          className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          {isBusy ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <Unlock className="w-3 h-3" />
                                          )}
                                          {isUnlocked ? 'Decrypt' : 'Unlock & Decrypt'}
                                        </button>
                                      )
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          disabled={loadingStudioId === entry.id || isBusy}
                                          onClick={() => void handleOpenInStudio(entry, dec, false)}
                                          className="px-2.5 py-1 text-xs font-medium bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          {loadingStudioId === entry.id ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <FileText className="w-3 h-3" />
                                          )}
                                          {dec.evaluation ? 'Review in Studio' : 'Load into Studio'}
                                        </button>
                                        {onAnalyzeDecryptedInStudio && (
                                          <button
                                            type="button"
                                            disabled={loadingStudioId === entry.id || isBusy}
                                            onClick={() => void handleOpenInStudio(entry, dec, true)}
                                            className="px-2.5 py-1 text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            {loadingStudioId === entry.id ? (
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                            ) : (
                                              <Sparkles className="w-3 h-3" />
                                            )}
                                            {dec.evaluation ? 'Re-analyze AI' : 'Analyze with AI'}
                                          </button>
                                        )}
                                        {dec.evaluation && onReattemptQuestionFresh && (
                                          <button
                                            type="button"
                                            disabled={loadingStudioId === entry.id || isBusy}
                                            onClick={() => {
                                              onReattemptQuestionFresh(dec);
                                              onClose();
                                            }}
                                            className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            <RotateCcw className="w-3 h-3" />
                                            Reattempt
                                          </button>
                                        )}
                                        {dec.attachmentsMeta.length > 0 && (
                                          <button
                                            type="button"
                                            disabled={isBusy || loadingStudioId === entry.id}
                                            onClick={() => handleViewAttachments(entry)}
                                            className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200 disabled:opacity-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            {isBusy ? (
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                            ) : (
                                              <Eye className="w-3 h-3" />
                                            )}
                                            File ({dec.attachmentsMeta.length})
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Decrypted PDF / Image Viewer Modal */}
      {viewingFiles && (
        <div className="fixed inset-0 z-60 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h4 className="text-sm font-semibold text-slate-900 truncate">
                Decrypted Files · {viewingFiles.title}
              </h4>
              <button
                type="button"
                aria-label="Close decrypted file viewer"
                onClick={() => {
                  viewingFiles.items.forEach((it) => URL.revokeObjectURL(it.url));
                  setViewingFiles(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-100">
              {viewingFiles.items.map((item, idx) =>
                item.mimeType === 'application/pdf' ? (
                  <iframe
                    key={idx}
                    src={item.url}
                    title={item.fileName}
                    className="w-full h-[70vh] rounded border border-slate-200 bg-white"
                  />
                ) : (
                  <div key={idx} className="bg-white p-2 rounded border border-slate-200">
                    <p className="text-xs text-slate-500 mb-2">{item.fileName}</p>
                    <img
                      src={item.url}
                      alt={item.fileName}
                      className="max-w-full mx-auto rounded"
                    />
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
