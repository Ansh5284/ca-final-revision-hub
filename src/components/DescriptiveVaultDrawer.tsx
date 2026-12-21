import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  DecryptedVaultPayload,
  DescriptiveEvaluation,
  DescriptiveQuestion,
  EncryptedVaultEntryMeta,
} from '../types/archive';
import {
  decryptVaultEntryAttachments,
  decryptVaultEntryPayload,
  deleteEncryptedVaultEntry,
} from '../services/descriptiveService';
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
  isLoadingVault: boolean;
  vaultPassphrase: string;
  onUnlockPassphrase: (passphrase: string) => void;
  onLockVault: () => void;
  onRefreshVault: () => Promise<void>;
  onLoadDecryptedIntoStudio: (payload: DecryptedVaultPayload) => void;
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
  isLoadingVault,
  vaultPassphrase,
  onUnlockPassphrase,
  onLockVault,
  onRefreshVault,
  onLoadDecryptedIntoStudio,
}) => {
  const [tab, setTab] = useState<'report' | 'vault'>(initialTab);
  const [passInput, setPassInput] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, DecryptedVaultPayload>>({});
  const [decryptingId, setDecryptingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [showSuggestedSolution, setShowSuggestedSolution] = useState(false);

  // Decrypted attachment viewer modal state
  const [viewingFiles, setViewingFiles] = useState<{
    title: string;
    items: Array<{ fileName: string; mimeType: string; url: string }>;
  } | null>(null);

  useEffect(() => {
    if (isOpen) setTab(initialTab);
  }, [isOpen, initialTab]);

  // Clean up decrypted object URLs when closing viewer
  useEffect(() => {
    return () => {
      if (viewingFiles) {
        viewingFiles.items.forEach((it) => URL.revokeObjectURL(it.url));
      }
    };
  }, [viewingFiles]);

  if (!isOpen) return null;

  const isUnlocked = vaultPassphrase.trim().length >= 8;

  const handleUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateVaultPassphrase(passInput);
    if (err) {
      setPassError(err);
      return;
    }
    setPassError(null);
    onUnlockPassphrase(passInput);
    setPassInput('');
  };

  const handleDecryptEntry = async (entry: EncryptedVaultEntryMeta) => {
    if (!communityUser || !isUnlocked) return;
    setDecryptingId(entry.id);
    setVaultError(null);
    try {
      const payload = await decryptVaultEntryPayload({
        entry,
        user: communityUser,
        passphrase: vaultPassphrase,
      });
      setDecryptedMap((prev) => ({ ...prev, [entry.id]: payload }));
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : 'Could not decrypt this entry. Check that your passkey matches the one used to save it.',
      );
    } finally {
      setDecryptingId(null);
    }
  };

  const handleViewAttachments = async (entry: EncryptedVaultEntryMeta) => {
    if (!communityUser || !isUnlocked) return;
    setDecryptingId(entry.id);
    setVaultError(null);
    try {
      let payload = decryptedMap[entry.id];
      if (!payload) {
        payload = await decryptVaultEntryPayload({
          entry,
          user: communityUser,
          passphrase: vaultPassphrase,
        });
        setDecryptedMap((prev) => ({ ...prev, [entry.id]: payload }));
      }
      const decryptedFiles = await decryptVaultEntryAttachments({
        entry,
        payload,
        user: communityUser,
        passphrase: vaultPassphrase,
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

  const handleDeleteEntry = async (entryId: string) => {
    if (!communityUser) return;
    setDeletingId(entryId);
    setVaultError(null);
    try {
      await deleteEncryptedVaultEntry(entryId, communityUser);
      setDecryptedMap((prev) => {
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
                    No CA Craft evaluation yet for this page
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Write your answer on the canvas or upload your handwritten PDF / photos, then
                    click Analyze with CA Craft AI for ICAI step-by-step scoring.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Score Summary */}
                  <div className="flex items-baseline justify-between pb-4 border-b border-slate-200">
                    <div>
                      <p className="text-xs text-slate-500">
                        CA Craft ICAI Examiner Assessment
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
                        ICAI Suggested Approach
                      </h4>
                      <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                        {evaluation.icaiSuggestedApproach}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Reference Suggested Solution from JSON (collapsible so student checks AFTER attempting) */}
              {activeQuestion?.suggestedAnswer && (
                <div className="border-t border-slate-200 pt-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowSuggestedSolution((s) => !s)}
                    className="w-full flex items-center justify-between py-2 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <BookOpen className="w-3.5 h-3.5 text-sky-700" />
                      Reference ICAI Suggested Answer &amp; Working Notes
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
            /* Encrypted Passkey Vault Tab */
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    Zero-Knowledge AES-256-GCM Vault
                  </span>
                  {isUnlocked && (
                    <button
                      type="button"
                      onClick={() => {
                        onLockVault();
                        setDecryptedMap({});
                      }}
                      className="text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Lock className="w-3 h-3" /> Lock
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Your answers, PDFs, and handwritten photos are encrypted in your browser using
                  your passkey + verified Google email before reaching Firebase. Neither other users
                  nor admins can read or view them.
                </p>

                {!isUnlocked ? (
                  <form onSubmit={handleUnlockSubmit} className="flex items-center gap-2 pt-1">
                    <input
                      type="password"
                      value={passInput}
                      onChange={(e) => setPassInput(e.target.value)}
                      placeholder="Enter your Vault Passkey (8+ chars)"
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Unlock
                    </button>
                  </form>
                ) : (
                  <p className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" /> Vault passkey active for this session
                  </p>
                )}
                {passError && <p className="text-xs text-rose-600">{passError}</p>}
              </div>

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
                  No saved vault records yet. Use Encrypt &amp; Save from the Exam Studio to back up
                  answers, PDFs, and AI reports privately.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {vaultEntries.map((entry) => {
                    const dec = decryptedMap[entry.id];
                    const isBusy = decryptingId === entry.id || deletingId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className="p-3.5 border border-slate-200 rounded-lg bg-white space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {dec ? dec.questionTitle : `Encrypted ${entry.subjectId.toUpperCase()} Answer`}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {entry.mode.toUpperCase()} ·{' '}
                              {new Date(entry.createdAtMs).toLocaleDateString()}
                              {entry.chunkCount > 0 ? ` · ${entry.chunkCount} encrypted chunks` : ''}
                              {dec?.evaluation
                                ? ` · Score ${dec.evaluation.awardedMarks}/${dec.evaluation.totalMarks}`
                                : ''}
                            </p>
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

                        <div className="flex flex-wrap items-center gap-2">
                          {!dec ? (
                            <button
                              type="button"
                              disabled={!isUnlocked || isBusy}
                              onClick={() => handleDecryptEntry(entry)}
                              className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 rounded-md inline-flex items-center gap-1 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Unlock className="w-3 h-3" />
                              )}
                              Decrypt
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onLoadDecryptedIntoStudio(dec);
                                  onClose();
                                }}
                                className="px-2.5 py-1 text-xs font-medium bg-sky-600 text-white hover:bg-sky-700 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="w-3 h-3" />
                                Load into Studio
                              </button>
                              {dec.attachmentsMeta.length > 0 && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleViewAttachments(entry)}
                                  className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  View Saved File ({dec.attachmentsMeta.length})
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
