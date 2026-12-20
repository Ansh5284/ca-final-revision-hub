import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  FileImage,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  DecryptedVaultPayload,
  DescriptiveEvaluation,
  EncryptedVaultEntryMeta,
} from '../types/archive';
import { decryptVaultEntryAttachments } from '../services/descriptiveService';

interface DecryptedAttachmentPreview {
  fileName: string;
  mimeType: string;
  url: string;
}

interface DescriptiveVaultPanelProps {
  user: User | null;
  activeEvaluation: DescriptiveEvaluation | null;
  activeEvaluationTitle: string;
  vaultEntries: EncryptedVaultEntryMeta[];
  decryptedMap: Record<string, DecryptedVaultPayload>;
  vaultPassphrase: string;
  isVaultUnlocked: boolean;
  isLoadingVault: boolean;
  vaultError: string | null;
  onUnlockVault: (passphrase: string) => Promise<void>;
  onLockVault: () => void;
  onSelectDecryptedEntry: (entry: EncryptedVaultEntryMeta, payload: DecryptedVaultPayload) => void;
  onDeleteVaultEntry: (entryId: string) => Promise<void>;
}

export const DescriptiveVaultPanel: React.FC<DescriptiveVaultPanelProps> = ({
  user,
  activeEvaluation,
  activeEvaluationTitle,
  vaultEntries,
  decryptedMap,
  vaultPassphrase,
  isVaultUnlocked,
  isLoadingVault,
  vaultError,
  onUnlockVault,
  onLockVault,
  onSelectDecryptedEntry,
  onDeleteVaultEntry,
}) => {
  const [passInput, setPassInput] = useState(vaultPassphrase);
  const [showPass, setShowPass] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [showApproach, setShowApproach] = useState(false);

  // Decrypted file modal viewer state
  const [viewingFilesTitle, setViewingFilesTitle] = useState<string | null>(null);
  const [decryptedFiles, setDecryptedFiles] = useState<DecryptedAttachmentPreview[]>([]);
  const [loadingFilesId, setLoadingFilesId] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    setPassInput(vaultPassphrase);
  }, [vaultPassphrase]);

  // Revoke object URLs whenever decrypted previews change or component unmounts
  useEffect(() => {
    return () => {
      decryptedFiles.forEach((f) => URL.revokeObjectURL(f.url));
    };
  }, [decryptedFiles]);

  const closeFileModal = () => {
    decryptedFiles.forEach((f) => URL.revokeObjectURL(f.url));
    setDecryptedFiles([]);
    setViewingFilesTitle(null);
    setFileError(null);
  };

  const handleOpenEncryptedFiles = async (
    entry: EncryptedVaultEntryMeta,
    payload: DecryptedVaultPayload,
  ) => {
    if (!user || !vaultPassphrase) return;
    setLoadingFilesId(entry.id);
    setFileError(null);
    try {
      const files = await decryptVaultEntryAttachments({
        entry,
        payload,
        user,
        passphrase: vaultPassphrase,
      });
      const previews = files.map((file) => {
        const blob = new Blob([file.bytes.slice().buffer], { type: file.mimeType });
        return {
          fileName: file.fileName,
          mimeType: file.mimeType,
          url: URL.createObjectURL(blob),
        };
      });
      setDecryptedFiles(previews);
      setViewingFilesTitle(payload.questionTitle);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not decrypt saved files.');
    } finally {
      setLoadingFilesId(null);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passInput.trim()) return;
    setUnlocking(true);
    try {
      await onUnlockVault(passInput.trim());
    } finally {
      setUnlocking(false);
    }
  };

  const scorePct =
    activeEvaluation && activeEvaluation.totalMarks > 0
      ? Math.round((activeEvaluation.awardedMarks / activeEvaluation.totalMarks) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Active AI Evaluation Report */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-indigo-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">
              AI Examiner Evaluation
            </h3>
          </div>
          {activeEvaluation && (
            <span className="text-sm font-bold font-mono tabular-nums text-indigo-800 whitespace-nowrap">
              {activeEvaluation.awardedMarks} / {activeEvaluation.totalMarks} ({scorePct}%)
            </span>
          )}
        </div>

        {!activeEvaluation ? (
          <div className="p-5 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800">
              No evaluation generated yet
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
              Type your answer in the structured canvas or upload a handwritten PDF / page images, then click <span className="font-semibold text-slate-700">Analyze Answer</span> for ICAI-style step-wise marking.
            </p>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-500">{activeEvaluationTitle}</div>
              <p className="text-sm text-slate-800 leading-relaxed">
                {activeEvaluation.overallSummary}
              </p>
            </div>

            {activeEvaluation.presentationFeedback && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1">
                <div className="text-xs font-bold text-slate-800">Presentation & Working Notes</div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {activeEvaluation.presentationFeedback}
                </p>
              </div>
            )}

            {activeEvaluation.missingConcepts && activeEvaluation.missingConcepts.length > 0 && (
              <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 space-y-1.5">
                <div className="text-xs font-bold text-amber-900">Key Points Missed</div>
                <ul className="list-disc pl-4 space-y-1 text-xs text-amber-900/90">
                  {activeEvaluation.missingConcepts.map((concept, idx) => (
                    <li key={idx}>{concept}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Rubric Breakdown */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Step-by-Step Rubric
              </div>
              <div className="space-y-2">
                {activeEvaluation.rubric.map((item, idx) => {
                  const statusTone =
                    item.status === 'met'
                      ? 'text-emerald-700'
                      : item.status === 'partial'
                        ? 'text-amber-700'
                        : 'text-rose-700';
                  return (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 p-3 space-y-1 bg-white"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{item.criterion}</span>
                        <span
                          className={`text-xs font-mono font-bold tabular-nums whitespace-nowrap ${statusTone}`}
                        >
                          {item.awardedMarks} / {item.maxMarks}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{item.comment}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {activeEvaluation.icaiSuggestedApproach && (
              <div className="border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setShowApproach((prev) => !prev)}
                  className="w-full flex items-center justify-between text-xs font-bold text-indigo-800 hover:text-indigo-900 cursor-pointer"
                >
                  <span>ICAI Suggested Approach & Key Takeaways</span>
                  {showApproach ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
                {showApproach && (
                  <p className="mt-2 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap bg-indigo-50/50 border border-indigo-100 rounded-lg p-3">
                    {activeEvaluation.icaiSuggestedApproach}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Zero-Knowledge Encrypted Vault */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Private Encrypted Vault ({vaultEntries.length})
            </h3>
          </div>
          {isVaultUnlocked ? (
            <button
              type="button"
              onClick={onLockVault}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" />
              Unlocked · Lock
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 whitespace-nowrap">
              <Lock className="w-3.5 h-3.5" />
              Locked
            </span>
          )}
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-600 leading-relaxed">
            Your saved answers, PDFs, and handwritten images are encrypted in your browser (AES-256-GCM) bound strictly to{' '}
            <span className="font-mono text-slate-800">{user?.email || 'your account'}</span> and your Vault Passphrase. Neither other students nor the admin can view or decrypt them.
          </p>

          {/* Passphrase Bar */}
          <form onSubmit={handleUnlockSubmit} className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPass ? 'text' : 'password'}
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder="Enter personal Vault Passphrase (min 6 chars)"
                aria-label="Vault Passphrase"
                className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                aria-label={showPass ? 'Hide passphrase' : 'Show passphrase'}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={unlocking || passInput.trim().length < 6}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {unlocking ? 'Decrypting…' : isVaultUnlocked ? 'Update Key' : 'Unlock Vault'}
            </button>
          </form>

          {vaultError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {vaultError}
            </p>
          )}
          {fileError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {fileError}
            </p>
          )}

          {/* Saved Submissions List */}
          {isLoadingVault ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading your encrypted vault…
            </div>
          ) : vaultEntries.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3 text-center">
              No encrypted submissions saved yet. Set a Vault Passphrase above and click{' '}
              <span className="font-semibold text-slate-700">Encrypt & Save to Vault</span> on any attempt.
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
              {vaultEntries.map((entry) => {
                const decrypted = decryptedMap[entry.id];
                const savedDate = new Date(entry.createdAtMs).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                });
                const modeLabel =
                  entry.mode === 'pdf'
                    ? 'PDF'
                    : entry.mode === 'images'
                      ? 'Images'
                      : 'Typed';

                return (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {decrypted ? decrypted.questionTitle : 'Encrypted Answer Record'}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                          <span className="uppercase font-semibold">{entry.subjectId}</span>
                          <span>·</span>
                          <span>{modeLabel}</span>
                          <span>·</span>
                          <span>{savedDate}</span>
                          {entry.chunkCount > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-mono">
                                {Math.max(1, Math.round(entry.totalCipherBytes / 1024))} KB encrypted
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      {decrypted?.evaluation && (
                        <span className="text-xs font-mono font-bold tabular-nums text-emerald-700 whitespace-nowrap">
                          {decrypted.evaluation.awardedMarks}/{decrypted.evaluation.totalMarks}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {decrypted ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelectDecryptedEntry(entry, decrypted)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3 text-indigo-700" />
                            Open Report / Answer
                          </button>
                          {decrypted.attachmentsMeta.length > 0 && (
                            <button
                              type="button"
                              disabled={loadingFilesId === entry.id}
                              onClick={() => handleOpenEncryptedFiles(entry, decrypted)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800 cursor-pointer"
                            >
                              {loadingFilesId === entry.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : entry.mode === 'pdf' ? (
                                <FileText className="w-3 h-3" />
                              ) : (
                                <FileImage className="w-3 h-3" />
                              )}
                              Decrypt {decrypted.attachmentsMeta.length}{' '}
                              {decrypted.attachmentsMeta.length === 1 ? 'File' : 'Files'}
                            </button>
                          )}
                        </>
                      ) : (
                        <span className="text-[11px] text-slate-500 italic">
                          Enter your Vault Passphrase above to decrypt
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteVaultEntry(entry.id)}
                        title="Permanently delete encrypted entry"
                        className="ml-auto p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Decrypted PDF / Handwritten Images Modal */}
      {viewingFilesTitle && decryptedFiles.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Decrypted locally in your browser
                </div>
                <h4 className="text-sm font-bold text-slate-900 truncate">{viewingFilesTitle}</h4>
              </div>
              <button
                type="button"
                onClick={closeFileModal}
                aria-label="Close decrypted viewer"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 bg-slate-50 flex-1">
              {decryptedFiles.map((file, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-3.5 py-2 border-b border-slate-200 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 truncate">{file.fileName}</span>
                    <a
                      href={file.url}
                      download={file.fileName}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:text-indigo-900 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </a>
                  </div>
                  {file.mimeType === 'application/pdf' ? (
                    <iframe
                      src={file.url}
                      title={file.fileName}
                      className="w-full h-[64vh] border-0"
                    />
                  ) : (
                    <div className="p-3 flex justify-center bg-slate-100">
                      <img
                        src={file.url}
                        alt={file.fileName}
                        className="max-h-[68vh] w-auto object-contain rounded border border-slate-200 bg-white"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
