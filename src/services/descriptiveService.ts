import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { DRIVE_CONFIG } from '../config/driveConfig';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  DecryptedVaultPayload,
  DescriptiveAnswerMode,
  DescriptiveAttachmentMeta,
  DescriptiveEvaluation,
  DescriptiveQuestion,
  EncryptedVaultEntryMeta,
  PreparedAnswerAttachment,
} from '../types/archive';
import type { AnswerCanvasBlock } from '../utils/descriptiveCanvas';
import type { SavedCalculationVariable } from '../utils/descriptiveCalc';
import {
  bytesToBase64,
  decryptBytesFromVault,
  decryptJsonFromVault,
  deriveVaultAesKey,
  encryptBytesForVault,
  encryptJsonForVault,
  generateRandomHex,
  hashOwnerEmail,
  MAX_CIPHER_CHUNK_CHARS,
  reassembleCipherChunks,
  splitCipherBase64IntoChunks,
  VAULT_ENCRYPTION_ALGO,
} from '../utils/vaultCrypto';
import { normalizeVaultQuestionKey } from '../utils/descriptiveVaultHydration';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGES_PER_QUESTION = 6;
export const MAX_PDF_ANALYSIS_BYTES = 7.5 * 1024 * 1024; // 7.5 MB for single-question Gemini analysis
export const MAX_BATCH_PDF_BYTES = 13.5 * 1024 * 1024; // 13.5 MB for combined multi-question batch analysis
export const MAX_BATCH_QUESTIONS = 10;
export const MAX_PDF_VAULT_BYTES = 3.1 * 1024 * 1024; // ~3.1 MB fits safely in <= 12 encrypted Firestore chunks
export const MAX_TOTAL_VAULT_CHUNKS = 12;

function toMillis(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'number') return ts;
  if (typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export function validateAttachmentSelection(
  mode: 'pdf' | 'images',
  files: File[],
): string | null {
  if (files.length === 0) {
    return mode === 'pdf'
      ? 'Please select a PDF file of your written answer.'
      : 'Please select 1 to 6 handwritten page images (JPG, PNG, or WebP).';
  }

  if (mode === 'pdf') {
    if (files.length > 1) {
      return 'Upload one PDF file per question.';
    }
    const file = files[0];
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      return 'Only PDF (.pdf) files are accepted in PDF upload mode.';
    }
    if (file.size > MAX_PDF_ANALYSIS_BYTES) {
      return 'PDF exceeds the 7.5 MB limit. Compress the scan or split by question.';
    }
    return null;
  }

  if (files.length > MAX_IMAGES_PER_QUESTION) {
    return `You can upload up to ${MAX_IMAGES_PER_QUESTION} page images per question.`;
  }

  for (const file of files) {
    const extOk = /\.(jpe?g|png|webp)$/i.test(file.name);
    if (!ALLOWED_IMAGE_TYPES.has(file.type) && !extOk) {
      return `Unsupported file "${file.name}". Please upload JPG, PNG, or WebP images.`;
    }
    if (file.size > 12 * 1024 * 1024) {
      return `Image "${file.name}" is larger than 12 MB.`;
    }
  }
  return null;
}

/**
 * Compresses handwritten answer photos cleanly in-browser (max 1600px edge, JPEG 0.80)
 * so text remains razor-sharp for Gemini Vision while staying small enough for the
 * free-tier encrypted Firestore vault.
 */
async function compressImageFileToJpeg(file: File): Promise<{
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image "${file.name}".`));
      el.src = objectUrl;
    });

    const maxEdge = 1600;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxEdge || height > maxEdge) {
      if (width >= height) {
        height = Math.round((height * maxEdge) / width);
        width = maxEdge;
      } else {
        width = Math.round((width * maxEdge) / height);
        height = maxEdge;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image compression is unavailable in this browser.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error(`Could not compress image "${file.name}".`));
        },
        'image/jpeg',
        0.8,
      );
    });

    const arrBuf = await blob.arrayBuffer();
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return {
      bytes: new Uint8Array(arrBuf),
      mimeType: 'image/jpeg',
      fileName: `${baseName}.jpg`,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareAnswerAttachments(
  mode: 'pdf' | 'images',
  files: File[],
): Promise<PreparedAnswerAttachment[]> {
  const validationError = validateAttachmentSelection(mode, files);
  if (validationError) {
    throw new Error(validationError);
  }

  const prepared: PreparedAnswerAttachment[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (mode === 'pdf') {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      prepared.push({
        id: `att-${Date.now()}-${i}`,
        fileName: file.name,
        mimeType: 'application/pdf',
        sizeBytes: bytes.byteLength,
        bytes,
        base64Data: bytesToBase64(bytes),
      });
    } else {
      const compressed = await compressImageFileToJpeg(file);
      const previewBlob = new Blob([compressed.bytes.slice().buffer], {
        type: compressed.mimeType,
      });
      prepared.push({
        id: `att-${Date.now()}-${i}`,
        fileName: compressed.fileName,
        mimeType: compressed.mimeType,
        sizeBytes: compressed.bytes.byteLength,
        bytes: compressed.bytes,
        base64Data: bytesToBase64(compressed.bytes),
        previewUrl: URL.createObjectURL(previewBlob),
      });
    }
  }

  return prepared;
}

export async function analyzeDescriptiveAnswerWithGemini(params: {
  user: User;
  question: DescriptiveQuestion;
  mode: DescriptiveAnswerMode;
  typedAnswer?: string;
  attachments?: PreparedAnswerAttachment[];
}): Promise<{
  evaluation: DescriptiveEvaluation;
  evaluatedAt: string;
  model: string;
  usedFallbackModel: boolean;
}> {
  const idToken = await params.user.getIdToken();
  const analyzeEndpoint = `${DRIVE_CONFIG.apiBaseUrl}/api/descriptive/analyze`;

  const res = await fetch(analyzeEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      subjectName: params.question.subjectName,
      questionTitle: params.question.title,
      commonScenario: params.question.commonScenario || '',
      questionPrompt: params.question.prompt,
      maxMarks: params.question.marks,
      expectedKeyPoints: params.question.expectedKeyPoints,
      suggestedAnswer: params.question.suggestedAnswer,
      markingScheme: params.question.markingScheme,
      markingRubric: params.question.markingRubric,
      mode: params.mode,
      typedAnswer: params.typedAnswer?.trim() || '',
      attachments:
        params.mode === 'typed'
          ? []
          : (params.attachments || []).map((att) => ({
              fileName: att.fileName,
              mimeType: att.mimeType,
              base64Data: att.base64Data,
            })),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    evaluation?: DescriptiveEvaluation;
    evaluatedAt?: string;
    model?: string;
    usedFallbackModel?: boolean;
    error?: string;
  };

  if (!res.ok || !data.evaluation) {
    if (res.status === 405) {
      throw new Error(
        'AI evaluation is unavailable on static-only hosting (HTTP 405, e.g. GitHub Pages) until VITE_API_BASE_URL is set in GitHub Secrets to your free Cloudflare Worker proxy (see cloudflare-worker/README.md) or published server URL.',
      );
    }
    if (res.status === 413) {
      throw new Error(
        'This PDF or image set is too large for evaluation. Please keep PDFs under 7.5 MB.',
      );
    }
    throw new Error(
      data.error || `AI descriptive evaluation failed (HTTP ${res.status}). Please try again.`,
    );
  }

  return {
    evaluation: data.evaluation,
    evaluatedAt: data.evaluatedAt || new Date().toISOString(),
    model: data.model || 'gemini-helium',
    usedFallbackModel: Boolean(data.usedFallbackModel),
  };
}

export interface BatchQuestionAnalysisInput {
  question: DescriptiveQuestion;
  mode: DescriptiveAnswerMode;
  typedAnswer?: string;
  pdfPageRangeLabel?: string;
}

export async function analyzeDescriptiveBatchWithGemini(params: {
  user: User;
  subjectName: string;
  combinedPdf?: { fileName: string; mimeType: 'application/pdf'; base64Data: string } | null;
  items: BatchQuestionAnalysisInput[];
}): Promise<{
  results: Array<{ questionId: string; evaluation: DescriptiveEvaluation }>;
  evaluatedAt: string;
  model: string;
  usedFallbackModel: boolean;
}> {
  if (params.items.length === 0) {
    throw new Error('Select at least 1 question for batch AI evaluation.');
  }
  if (params.items.length > MAX_BATCH_QUESTIONS) {
    throw new Error(`Batch AI evaluation supports up to ${MAX_BATCH_QUESTIONS} questions at once.`);
  }

  const idToken = await params.user.getIdToken();
  const batchEndpoint = `${DRIVE_CONFIG.apiBaseUrl}/api/descriptive/analyze-batch`;

  const res = await fetch(batchEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      subjectName: params.subjectName,
      combinedPdf: params.combinedPdf || null,
      items: params.items.map((item) => ({
        questionId: item.question.id,
        questionRef: item.question.questionRef || item.question.questionNo || 'Q',
        questionTitle: item.question.title,
        commonScenario: item.question.commonScenario || '',
        questionPrompt: item.question.prompt,
        maxMarks: item.question.marks,
        expectedKeyPoints: item.question.expectedKeyPoints,
        suggestedAnswer: item.question.suggestedAnswer,
        markingScheme: item.question.markingScheme,
        markingRubric: item.question.markingRubric,
        mode: item.mode,
        typedAnswer: item.typedAnswer?.trim() || '',
        pdfPageRangeLabel: item.pdfPageRangeLabel || '',
      })),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    results?: Array<{ questionId: string; evaluation: DescriptiveEvaluation }>;
    evaluatedAt?: string;
    model?: string;
    usedFallbackModel?: boolean;
    error?: string;
  };

  if (!res.ok || !Array.isArray(data.results)) {
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'Batch AI endpoint (/api/descriptive/analyze-batch) was not found on your API proxy. If using GitHub Pages, re-deploy the latest cloudflare-worker/worker.js to your Cloudflare Worker.',
      );
    }
    if (res.status === 413) {
      throw new Error(
        'The combined batch PDF is too large for a single AI request (limit 13.5 MB). Compress the PDF or split into two smaller batches.',
      );
    }
    throw new Error(
      data.error || `Batch AI evaluation failed (HTTP ${res.status}). Please try again.`,
    );
  }

  return {
    results: data.results,
    evaluatedAt: data.evaluatedAt || new Date().toISOString(),
    model: data.model || 'gemini-helium',
    usedFallbackModel: Boolean(data.usedFallbackModel),
  };
}

/**
 * Encrypts the student's descriptive submission (answers, tables, saved variables,
 * AI evaluation, AND every PDF/image binary) strictly in the browser with AES-256-GCM
 * using the user's active password-unlocked Master Vault Key (zero repeated prompts),
 * then saves the ciphertext to the owner-only Firestore free-tier vault.
 */
export async function saveSubmissionToEncryptedVault(params: {
  user: User;
  vaultKey: CryptoKey;
  question: DescriptiveQuestion;
  mode: DescriptiveAnswerMode;
  typedAnswer?: string;
  canvasBlocks?: AnswerCanvasBlock[];
  savedVariables?: SavedCalculationVariable[];
  evaluation?: DescriptiveEvaluation;
  attachments?: PreparedAnswerAttachment[];
}): Promise<{
  entry: EncryptedVaultEntryMeta;
  payload: DecryptedVaultPayload;
}> {
  if (!params.user.email || !params.user.emailVerified) {
    throw new Error('A verified account email is required to save to the encrypted vault.');
  }

  const attachments = params.mode === 'typed' ? [] : params.attachments || [];
  if (params.mode === 'pdf' && attachments[0] && attachments[0].sizeBytes > MAX_PDF_VAULT_BYTES) {
    throw new Error(
      'This PDF is over 3.1 MB and exceeds the free-tier encrypted vault storage cap. You can still run AI evaluation directly, or compress/split the PDF under 3 MB to store it in your encrypted vault.',
    );
  }

  const submissionId = `vault_${Date.now()}_${generateRandomHex(4)}`;
  const saltHex = generateRandomHex(16); // 32 lowercase hex chars
  const ownerEmailHash = await hashOwnerEmail(params.user.email);
  const key = params.vaultKey;

  // Encrypt each attachment binary first and verify chunk budget (<= 12 chunks total)
  const attachmentsMeta: DescriptiveAttachmentMeta[] = [];
  const pendingChunkDocs: Array<{
    chunkId: string;
    attachmentIndex: number;
    chunkIndex: number;
    totalChunks: number;
    ivHex: string;
    cipherData: string;
  }> = [];
  let totalCipherBytes = 0;

  for (let i = 0; i < attachments.length; i++) {
    const att = attachments[i];
    const encryptedBin = await encryptBytesForVault({
      bytes: att.bytes,
      key,
      email: params.user.email,
      uid: params.user.uid,
      submissionId,
      attachmentIndex: i,
    });
    const chunks = splitCipherBase64IntoChunks(encryptedBin.cipherBase64, MAX_CIPHER_CHUNK_CHARS);
    totalCipherBytes += encryptedBin.cipherByteLength;

    attachmentsMeta.push({
      attachmentIndex: i,
      fileName: att.fileName,
      mimeType: att.mimeType,
      originalSizeBytes: att.sizeBytes,
      chunkCount: chunks.length,
      ivHex: encryptedBin.ivHex,
    });

    chunks.forEach((cipherData, chunkIdx) => {
      pendingChunkDocs.push({
        chunkId: `att${i}_chunk${chunkIdx}`,
        attachmentIndex: i,
        chunkIndex: chunkIdx,
        totalChunks: chunks.length,
        ivHex: encryptedBin.ivHex,
        cipherData,
      });
    });
  }

  if (pendingChunkDocs.length > MAX_TOTAL_VAULT_CHUNKS) {
    throw new Error(
      `Encrypted attachments require ${pendingChunkDocs.length} chunks (free-tier vault limit is ${MAX_TOTAL_VAULT_CHUNKS} chunks / ~3 MB total). Reduce PDF size or upload fewer images per question.`,
    );
  }

  const payload: DecryptedVaultPayload = {
    questionId: params.question.id,
    questionTitle: params.question.title,
    questionPrompt: params.question.prompt,
    subjectId: params.question.subjectId,
    subjectName: params.question.subjectName,
    maxMarks: params.question.marks,
    mode: params.mode,
    typedAnswer: params.typedAnswer?.trim() || undefined,
    canvasBlocks: params.canvasBlocks
      ? (params.canvasBlocks as unknown as Array<Record<string, unknown>>)
      : undefined,
    savedVariables: params.savedVariables,
    attachmentsMeta,
    evaluation: params.evaluation,
    savedAt: new Date().toISOString(),
  };

  const encryptedPayloadRes = await encryptJsonForVault({
    data: payload,
    key,
    email: params.user.email,
    uid: params.user.uid,
    submissionId,
  });

  if (encryptedPayloadRes.cipherBase64.length > 240_000) {
    throw new Error('Typed answer payload is too large for a single encrypted vault entry.');
  }

  const safeQuestionId = normalizeVaultQuestionKey(params.question.id);

  const parentRef = doc(db, 'descriptiveSubmissions', submissionId);
  try {
    // 1. Write parent vault document first so subcollection Master Gate rules verify parent ownership
    await setDoc(parentRef, {
      ownerId: params.user.uid,
      ownerEmailHash,
      subjectId: params.question.subjectId,
      questionId: safeQuestionId,
      mode: params.mode,
      encryptionAlgo: VAULT_ENCRYPTION_ALGO,
      saltHex,
      payloadIvHex: encryptedPayloadRes.ivHex,
      encryptedPayload: encryptedPayloadRes.cipherBase64,
      chunkCount: pendingChunkDocs.length,
      totalCipherBytes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `descriptiveSubmissions/${submissionId}`);
  }

  // 2. Write encrypted binary chunks sequentially/concurrently under parent
  if (pendingChunkDocs.length > 0) {
    try {
      await Promise.all(
        pendingChunkDocs.map((chunk) =>
          setDoc(doc(db, 'descriptiveSubmissions', submissionId, 'encryptedChunks', chunk.chunkId), {
            submissionId,
            ownerId: params.user.uid,
            attachmentIndex: chunk.attachmentIndex,
            chunkIndex: chunk.chunkIndex,
            totalChunks: chunk.totalChunks,
            ivHex: chunk.ivHex,
            cipherData: chunk.cipherData,
            createdAt: serverTimestamp(),
          }),
        ),
      );
    } catch (err) {
      // Clean up parent doc if chunk write fails midway so no orphaned vault record remains
      await deleteDoc(parentRef).catch(() => {});
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `descriptiveSubmissions/${submissionId}/encryptedChunks`,
      );
    }
  }

  const nowMs = Date.now();
  return {
    entry: {
      id: submissionId,
      ownerId: params.user.uid,
      ownerEmailHash,
      subjectId: params.question.subjectId,
      questionId: safeQuestionId,
      mode: params.mode,
      encryptionAlgo: VAULT_ENCRYPTION_ALGO,
      saltHex,
      payloadIvHex: encryptedPayloadRes.ivHex,
      encryptedPayload: encryptedPayloadRes.cipherBase64,
      chunkCount: pendingChunkDocs.length,
      totalCipherBytes,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    },
    payload,
  };
}

export async function listEncryptedVaultEntries(user: User): Promise<EncryptedVaultEntryMeta[]> {
  try {
    // Filter strictly by ownerId == user.uid (matches owner-only allow list rule; sorts client-side to avoid composite index)
    const q = query(
      collection(db, 'descriptiveSubmissions'),
      where('ownerId', '==', user.uid),
      limit(200),
    );
    const snap = await getDocs(q);
    const entries: EncryptedVaultEntryMeta[] = snap.docs.map((d) => {
      const data = d.data();
      const algo =
        data.encryptionAlgo === 'AES-256-GCM-WRAPPED'
          ? 'AES-256-GCM-WRAPPED'
          : 'AES-256-GCM-PBKDF2';
      return {
        id: d.id,
        ownerId: String(data.ownerId || ''),
        ownerEmailHash: String(data.ownerEmailHash || ''),
        subjectId: data.subjectId || 'fr',
        questionId: String(data.questionId || ''),
        mode: data.mode || 'typed',
        encryptionAlgo: algo,
        saltHex: String(data.saltHex || ''),
        payloadIvHex: String(data.payloadIvHex || ''),
        encryptedPayload: String(data.encryptedPayload || ''),
        chunkCount: Number(data.chunkCount) || 0,
        totalCipherBytes: Number(data.totalCipherBytes) || 0,
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
    return entries.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'descriptiveSubmissions');
  }
}

async function resolveKeyForVaultEntry(params: {
  entry: EncryptedVaultEntryMeta;
  user: User;
  vaultKey?: CryptoKey | null;
  legacyPassphrase?: string;
}): Promise<CryptoKey> {
  if (!params.user.email) {
    throw new Error('Verified email is required to decrypt your vault.');
  }
  if (params.entry.encryptionAlgo === 'AES-256-GCM-WRAPPED') {
    if (!params.vaultKey) {
      throw new Error('Your encrypted vault is currently locked. Confirm your account password to unlock it.');
    }
    return params.vaultKey;
  }
  // Legacy AES-256-GCM-PBKDF2 entry
  if (!params.legacyPassphrase) {
    throw new Error('This older entry was saved with a manual passkey. Enter that legacy passkey to open it.');
  }
  return deriveVaultAesKey({
    passphrase: params.legacyPassphrase,
    email: params.user.email,
    uid: params.user.uid,
    saltHex: params.entry.saltHex,
  });
}

export async function decryptVaultEntryPayload(params: {
  entry: EncryptedVaultEntryMeta;
  user: User;
  vaultKey?: CryptoKey | null;
  legacyPassphrase?: string;
}): Promise<DecryptedVaultPayload> {
  if (!params.user.email) {
    throw new Error('Verified email is required to decrypt your vault.');
  }
  const key = await resolveKeyForVaultEntry(params);
  return decryptJsonFromVault<DecryptedVaultPayload>({
    cipherBase64: params.entry.encryptedPayload,
    ivHex: params.entry.payloadIvHex,
    key,
    email: params.user.email,
    uid: params.user.uid,
    submissionId: params.entry.id,
  });
}

export async function decryptVaultEntryAttachments(params: {
  entry: EncryptedVaultEntryMeta;
  payload: DecryptedVaultPayload;
  user: User;
  vaultKey?: CryptoKey | null;
  legacyPassphrase?: string;
}): Promise<Array<{ fileName: string; mimeType: string; bytes: Uint8Array }>> {
  if (!params.user.email) {
    throw new Error('Verified email is required to decrypt your saved files.');
  }
  if (!params.payload.attachmentsMeta || params.payload.attachmentsMeta.length === 0) {
    return [];
  }

  let chunkSnap;
  try {
    const q = query(
      collection(db, 'descriptiveSubmissions', params.entry.id, 'encryptedChunks'),
      where('ownerId', '==', params.user.uid),
    );
    chunkSnap = await getDocs(q);
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.LIST,
      `descriptiveSubmissions/${params.entry.id}/encryptedChunks`,
    );
  }

  const byAttachment = new Map<
    number,
    Array<{ chunkIndex: number; totalChunks: number; cipherData: string; ivHex: string }>
  >();

  for (const d of chunkSnap.docs) {
    const data = d.data();
    const attIdx = Number(data.attachmentIndex);
    const list = byAttachment.get(attIdx) || [];
    list.push({
      chunkIndex: Number(data.chunkIndex),
      totalChunks: Number(data.totalChunks),
      cipherData: String(data.cipherData || ''),
      ivHex: String(data.ivHex || ''),
    });
    byAttachment.set(attIdx, list);
  }

  const key = await resolveKeyForVaultEntry(params);

  const results: Array<{ fileName: string; mimeType: string; bytes: Uint8Array }> = [];
  for (const meta of params.payload.attachmentsMeta) {
    const chunks = byAttachment.get(meta.attachmentIndex) || [];
    const cipherBase64 = reassembleCipherChunks(chunks);
    const ivHex = meta.ivHex || chunks[0]?.ivHex || '';
    const plainBytes = await decryptBytesFromVault({
      cipherBase64,
      ivHex,
      key,
      email: params.user.email,
      uid: params.user.uid,
      submissionId: params.entry.id,
      attachmentIndex: meta.attachmentIndex,
    });
    results.push({
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      bytes: plainBytes,
    });
  }

  return results;
}

export async function deleteEncryptedVaultEntry(entryId: string, user: User): Promise<void> {
  // Delete encrypted chunks first while parent document still exists (Master Gate requirement)
  try {
    const q = query(
      collection(db, 'descriptiveSubmissions', entryId, 'encryptedChunks'),
      where('ownerId', '==', user.uid),
    );
    const snap = await getDocs(q);
    await Promise.all(
      snap.docs.map((chunkDoc) =>
        deleteDoc(doc(db, 'descriptiveSubmissions', entryId, 'encryptedChunks', chunkDoc.id)),
      ),
    );
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `descriptiveSubmissions/${entryId}/encryptedChunks`,
    );
  }

  try {
    await deleteDoc(doc(db, 'descriptiveSubmissions', entryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `descriptiveSubmissions/${entryId}`);
  }
}

/**
 * Updates an existing AES-256-GCM-WRAPPED vault entry's encrypted metadata payload
 * with a newly generated AI evaluation report WITHOUT re-uploading or duplicating
 * any encrypted PDF/image binary chunks.
 */
export async function updateVaultEntryEvaluation(params: {
  entry: EncryptedVaultEntryMeta;
  user: User;
  vaultKey: CryptoKey;
  evaluation: DescriptiveEvaluation;
  evaluatedAt?: string;
}): Promise<DecryptedVaultPayload> {
  if (!params.user.email || !params.user.emailVerified) {
    throw new Error('Verified email is required to sync AI reports to your Private Vault.');
  }
  if (params.entry.encryptionAlgo !== 'AES-256-GCM-WRAPPED') {
    throw new Error('Only password-unlocked vault entries support automatic report syncing.');
  }

  const existingPayload = await decryptVaultEntryPayload({
    entry: params.entry,
    user: params.user,
    vaultKey: params.vaultKey,
  });

  const updatedPayload: DecryptedVaultPayload = {
    ...existingPayload,
    evaluation: params.evaluation,
    savedAt: params.evaluatedAt || new Date().toISOString(),
  };

  const reEncrypted = await encryptJsonForVault({
    data: updatedPayload,
    key: params.vaultKey,
    email: params.user.email,
    uid: params.user.uid,
    submissionId: params.entry.id,
  });

  if (reEncrypted.cipherBase64.length > 240_000) {
    throw new Error('Updated encrypted vault payload exceeds the single-document limit.');
  }

  try {
    await updateDoc(doc(db, 'descriptiveSubmissions', params.entry.id), {
      payloadIvHex: reEncrypted.ivHex,
      encryptedPayload: reEncrypted.cipherBase64,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `descriptiveSubmissions/${params.entry.id}`);
  }

  return updatedPayload;
}
