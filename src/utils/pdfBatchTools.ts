import { PDFDocument } from 'pdf-lib';
import type { PreparedAnswerAttachment } from '../types/archive';
import { bytesToBase64 } from './vaultCrypto';

export interface ParsedPageRangeResult {
  valid: boolean;
  pages: number[];
  normalizedLabel: string;
  error?: string;
}

/**
 * Formats a sorted array of 1-based page numbers into compact human-readable notation (e.g. "1-3, 5").
 */
export function formatPageNumbersCompact(pages: number[]): string {
  if (pages.length === 0) return '';
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    if (curr === prev + 1) {
      prev = curr;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = curr;
      prev = curr;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

/**
 * Parses flexible 1-based page range strings like "1-3", "4", or "1-2, 5, 7-8"
 * and validates them against the PDF's actual total page count.
 */
export function parsePageRangeInput(input: string, totalPages: number): ParsedPageRangeResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: true, pages: [], normalizedLabel: '' };
  }
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { valid: false, pages: [], normalizedLabel: '', error: 'Invalid PDF page count.' };
  }

  const pageSet = new Set<number>();
  const tokens = trimmed.split(',').map((t) => t.trim()).filter(Boolean);

  if (tokens.length === 0) {
    return { valid: true, pages: [], normalizedLabel: '' };
  }

  for (const token of tokens) {
    const singleMatch = /^(\d+)$/.exec(token);
    if (singleMatch) {
      const page = Number(singleMatch[1]);
      if (page < 1 || page > totalPages) {
        return {
          valid: false,
          pages: [],
          normalizedLabel: '',
          error: `Page ${page} is out of range (PDF has ${totalPages} page${totalPages === 1 ? '' : 's'}).`,
        };
      }
      pageSet.add(page);
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        return {
          valid: false,
          pages: [],
          normalizedLabel: '',
          error: `Range ${start}-${end} exceeds PDF page count (1-${totalPages}).`,
        };
      }
      if (end < start) {
        return {
          valid: false,
          pages: [],
          normalizedLabel: '',
          error: `Range ${start}-${end} is reversed. Use ${end}-${start}.`,
        };
      }
      for (let p = start; p <= end; p++) {
        pageSet.add(p);
      }
      continue;
    }

    return {
      valid: false,
      pages: [],
      normalizedLabel: '',
      error: `Invalid page range "${token}". Use formats like "1-3" or "1, 4-5".`,
    };
  }

  const pages = Array.from(pageSet).sort((a, b) => a - b);
  return {
    valid: true,
    pages,
    normalizedLabel: formatPageNumbersCompact(pages),
  };
}

/**
 * Evenly distributes PDF pages across N questions as a quick-fill starting point.
 */
export function suggestEvenPageRanges(questionCount: number, totalPages: number): string[] {
  if (questionCount <= 0 || totalPages <= 0) return [];
  const result: string[] = [];
  let cursor = 1;

  for (let i = 0; i < questionCount; i++) {
    const remainingQuestions = questionCount - i;
    const remainingPages = totalPages - cursor + 1;
    if (remainingPages <= 0) {
      result.push('');
      continue;
    }
    const take = Math.max(1, Math.floor(remainingPages / remainingQuestions));
    const end = Math.min(totalPages, cursor + take - 1);
    result.push(cursor === end ? `${cursor}` : `${cursor}-${end}`);
    cursor = end + 1;
  }

  return result;
}

/**
 * Reads the total number of pages in a PDF binary in-browser.
 */
export async function inspectPdfPageCount(pdfBytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  return doc.getPageCount();
}

export interface SplitPdfRequestItem {
  questionId: string;
  fileNamePrefix: string;
  pages: number[]; // 1-based page numbers
}

export interface SplitPdfOutputItem {
  questionId: string;
  fileName: string;
  bytes: Uint8Array;
  base64Data: string;
  pageCount: number;
  pageLabel: string;
}

/**
 * Splits a single combined answer PDF into clean, independent per-question PDFs using pdf-lib.
 * Each split PDF only contains that question's pages so every question can be stored independently
 * in the encrypted vault and stays compact under free-tier limits.
 */
export async function splitPdfByPageRanges(
  combinedPdfBytes: Uint8Array,
  requests: SplitPdfRequestItem[],
): Promise<Map<string, SplitPdfOutputItem>> {
  const srcDoc = await PDFDocument.load(combinedPdfBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const outputMap = new Map<string, SplitPdfOutputItem>();

  for (const req of requests) {
    const validPages = Array.from(new Set(req.pages))
      .filter((p) => Number.isInteger(p) && p >= 1 && p <= totalPages)
      .sort((a, b) => a - b);

    if (validPages.length === 0) continue;

    const destDoc = await PDFDocument.create();
    const zeroBased = validPages.map((p) => p - 1);
    const copiedPages = await destDoc.copyPages(srcDoc, zeroBased);
    for (const page of copiedPages) {
      destDoc.addPage(page);
    }

    const bytes = await destDoc.save();
    const pageLabel = formatPageNumbersCompact(validPages);
    const safePrefix =
      req.fileNamePrefix.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) ||
      'answer';
    const safeRange = pageLabel.replace(/[^0-9a-zA-Z-]+/g, '_');

    outputMap.set(req.questionId, {
      questionId: req.questionId,
      fileName: `${safePrefix}_p${safeRange}.pdf`,
      bytes,
      base64Data: bytesToBase64(bytes),
      pageCount: validPages.length,
      pageLabel,
    });
  }

  return outputMap;
}

export interface MergedBatchPdfResult {
  mergedPdfBytes: Uint8Array | null;
  mergedBase64: string;
  totalPages: number;
  pageRangesByQuestionId: Record<string, { startPage: number; endPage: number; label: string }>;
}

/**
 * Merges individual question-wise PDFs and/or handwritten JPEG/PNG images into a single
 * combined PDF so all questions can be evaluated in ONE single Gemini batch API request.
 */
export async function mergeQuestionAttachmentsIntoBatchPdf(
  items: Array<{
    questionId: string;
    attachments: PreparedAnswerAttachment[];
  }>,
): Promise<MergedBatchPdfResult> {
  const mergedDoc = await PDFDocument.create();
  const pageRangesByQuestionId: Record<
    string,
    { startPage: number; endPage: number; label: string }
  > = {};
  let currentPageCursor = 0;

  for (const item of items) {
    if (!item.attachments || item.attachments.length === 0) continue;
    const questionStartPage = currentPageCursor + 1;

    for (const att of item.attachments) {
      if (att.mimeType === 'application/pdf') {
        const srcDoc = await PDFDocument.load(att.bytes, { ignoreEncryption: true });
        const indices = srcDoc.getPageIndices();
        if (indices.length > 0) {
          const copied = await mergedDoc.copyPages(srcDoc, indices);
          for (const page of copied) {
            mergedDoc.addPage(page);
            currentPageCursor += 1;
          }
        }
      } else if (att.mimeType === 'image/jpeg' || att.mimeType === 'image/png') {
        const embedded =
          att.mimeType === 'image/png'
            ? await mergedDoc.embedPng(att.bytes)
            : await mergedDoc.embedJpg(att.bytes);
        const maxWidth = 595.28; // A4 pt width
        const maxHeight = 841.89; // A4 pt height
        const scale = Math.min(maxWidth / embedded.width, maxHeight / embedded.height, 1);
        const drawW = Math.max(1, embedded.width * scale);
        const drawH = Math.max(1, embedded.height * scale);
        const page = mergedDoc.addPage([drawW, drawH]);
        page.drawImage(embedded, { x: 0, y: 0, width: drawW, height: drawH });
        currentPageCursor += 1;
      }
    }

    if (currentPageCursor >= questionStartPage) {
      const label =
        questionStartPage === currentPageCursor
          ? `${questionStartPage}`
          : `${questionStartPage}-${currentPageCursor}`;
      pageRangesByQuestionId[item.questionId] = {
        startPage: questionStartPage,
        endPage: currentPageCursor,
        label,
      };
    }
  }

  if (currentPageCursor === 0) {
    return {
      mergedPdfBytes: null,
      mergedBase64: '',
      totalPages: 0,
      pageRangesByQuestionId,
    };
  }

  const mergedPdfBytes = await mergedDoc.save();
  return {
    mergedPdfBytes,
    mergedBase64: bytesToBase64(mergedPdfBytes),
    totalPages: currentPageCursor,
    pageRangesByQuestionId,
  };
}
