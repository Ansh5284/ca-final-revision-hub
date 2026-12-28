import type {
  DescriptiveAnswerMode,
  DescriptiveQuestion,
  DescriptiveTestPaper,
  EncryptedVaultEntryMeta,
  PreparedAnswerAttachment,
} from '../types/archive';
import { bytesToBase64 } from './vaultCrypto';

/**
 * Matches the Firestore-safe questionId sanitization used when saving encrypted vault entries.
 */
export function normalizeVaultQuestionKey(questionId: string): string {
  return questionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'custom_question';
}

/**
 * Finds the newest encrypted vault entry matching a question (by exact ID or Firestore-safe ID).
 * When preferredMode is 'pdf' or 'images', prioritizes entries with saved binary chunks in that mode,
 * falling back to any saved file attachment entry for that question.
 */
export function findMatchingVaultEntryForQuestion(
  entries: EncryptedVaultEntryMeta[],
  questionId: string,
  preferredMode?: DescriptiveAnswerMode,
): EncryptedVaultEntryMeta | null {
  if (!questionId || entries.length === 0) return null;
  const normalizedTarget = normalizeVaultQuestionKey(questionId);

  const matching = entries
    .filter(
      (entry) =>
        entry.questionId === questionId ||
        normalizeVaultQuestionKey(entry.questionId) === normalizedTarget,
    )
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  if (matching.length === 0) return null;

  if (preferredMode === 'pdf' || preferredMode === 'images') {
    const exactModeWithFiles = matching.find(
      (entry) => entry.mode === preferredMode && entry.chunkCount > 0,
    );
    if (exactModeWithFiles) return exactModeWithFiles;
  }

  const anyWithFiles = matching.find(
    (entry) => (entry.mode === 'pdf' || entry.mode === 'images') && entry.chunkCount > 0,
  );
  if (anyWithFiles) return anyWithFiles;

  if (preferredMode === 'pdf' || preferredMode === 'images') {
    return null;
  }

  return matching[0];
}

/**
 * Resolves the full original catalog DescriptiveQuestion (including ICAI rubric, marking scheme,
 * common scenario, and suggested answer) so restoring a vault entry later preserves full AI grading context.
 */
export function findCatalogQuestionById(
  tests: DescriptiveTestPaper[],
  questionId: string,
): DescriptiveQuestion | null {
  if (!questionId || tests.length === 0) return null;
  const normalizedTarget = normalizeVaultQuestionKey(questionId);

  for (const testPaper of tests) {
    for (const q of testPaper.questions) {
      if (q.id === questionId || normalizeVaultQuestionKey(q.id) === normalizedTarget) {
        return q;
      }
    }
  }
  return null;
}

/**
 * Converts decrypted binary vault files into PreparedAnswerAttachment objects ready for
 * Studio display, preview, re-saving, and direct Gemini AI analysis.
 */
export function buildPreparedAttachmentsFromDecrypted(
  files: Array<{ fileName: string; mimeType: string; bytes: Uint8Array }>,
  entryId: string,
  options?: {
    savedAtIso?: string;
    createObjectUrl?: (blob: Blob) => string;
  },
): PreparedAnswerAttachment[] {
  return files.map((file, idx) => {
    const isImage = file.mimeType.startsWith('image/');
    let previewUrl: string | undefined;
    if (isImage && options?.createObjectUrl) {
      try {
        const blob = new Blob([file.bytes.slice().buffer], { type: file.mimeType });
        previewUrl = options.createObjectUrl(blob);
      } catch {
        previewUrl = undefined;
      }
    }

    return {
      id: `vault-${entryId}-${idx}`,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.bytes.byteLength,
      bytes: file.bytes,
      base64Data: bytesToBase64(file.bytes),
      previewUrl,
      sourceVaultEntryId: entryId,
      savedAtIso: options?.savedAtIso,
    };
  });
}
