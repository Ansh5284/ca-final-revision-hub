import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  formatPageNumbersCompact,
  inspectPdfPageCount,
  mergeQuestionAttachmentsIntoBatchPdf,
  parsePageRangeInput,
  splitPdfByPageRanges,
  suggestEvenPageRanges,
} from './pdfBatchTools';
import { bytesToBase64 } from './vaultCrypto';

async function createSamplePdfBytes(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Page ${i + 1}`, { x: 40, y: 780, size: 18 });
  }
  return await doc.save();
}

test('parsePageRangeInput handles ranges, single pages, deduplication, and invalid bounds', () => {
  assert.deepEqual(parsePageRangeInput('1-3', 10), {
    valid: true,
    pages: [1, 2, 3],
    normalizedLabel: '1-3',
  });
  assert.deepEqual(parsePageRangeInput('5, 1-2, 2, 7-8', 10), {
    valid: true,
    pages: [1, 2, 5, 7, 8],
    normalizedLabel: '1-2, 5, 7-8',
  });
  assert.deepEqual(parsePageRangeInput('', 10), {
    valid: true,
    pages: [],
    normalizedLabel: '',
  });
  assert.equal(parsePageRangeInput('1-12', 10).valid, false);
  assert.equal(parsePageRangeInput('5-2', 10).valid, false);
  assert.equal(parsePageRangeInput('abc', 10).valid, false);
  assert.equal(formatPageNumbersCompact([3, 1, 2, 5]), '1-3, 5');
});

test('suggestEvenPageRanges distributes pages cleanly across questions', () => {
  assert.deepEqual(suggestEvenPageRanges(3, 9), ['1-3', '4-6', '7-9']);
  assert.deepEqual(suggestEvenPageRanges(4, 10), ['1-2', '3-4', '5-7', '8-10']);
  assert.deepEqual(suggestEvenPageRanges(4, 2), ['1', '2', '', '']);
});

test('splitPdfByPageRanges splits a combined multi-question PDF into independent per-question PDFs', async () => {
  const combinedBytes = await createSamplePdfBytes(7);
  assert.equal(await inspectPdfPageCount(combinedBytes), 7);

  const splitMap = await splitPdfByPageRanges(combinedBytes, [
    { questionId: 'q1', fileNamePrefix: 'Q1(a)', pages: [1, 2, 3] },
    { questionId: 'q2', fileNamePrefix: 'Q1(b)', pages: [4, 5] },
    { questionId: 'q3', fileNamePrefix: 'Q2', pages: [6, 7] },
  ]);

  assert.equal(splitMap.size, 3);
  const q1 = splitMap.get('q1')!;
  const q2 = splitMap.get('q2')!;
  const q3 = splitMap.get('q3')!;

  assert.equal(q1.pageCount, 3);
  assert.equal(await inspectPdfPageCount(q1.bytes), 3);
  assert.equal(q1.pageLabel, '1-3');
  assert.equal(q1.fileName, 'Q1_a_p1-3.pdf');

  assert.equal(q2.pageCount, 2);
  assert.equal(await inspectPdfPageCount(q2.bytes), 2);
  assert.equal(q3.pageCount, 2);
  assert.equal(await inspectPdfPageCount(q3.bytes), 2);
});

test('mergeQuestionAttachmentsIntoBatchPdf merges separate per-question PDFs with exact page mapping', async () => {
  const pdfQ1 = await createSamplePdfBytes(3);
  const pdfQ2 = await createSamplePdfBytes(2);
  const pdfQ3 = await createSamplePdfBytes(4);

  const merged = await mergeQuestionAttachmentsIntoBatchPdf([
    {
      questionId: 'q1',
      attachments: [
        {
          id: 'a1',
          fileName: 'q1.pdf',
          mimeType: 'application/pdf',
          sizeBytes: pdfQ1.byteLength,
          bytes: pdfQ1,
          base64Data: bytesToBase64(pdfQ1),
        },
      ],
    },
    {
      questionId: 'q2',
      attachments: [
        {
          id: 'a2',
          fileName: 'q2.pdf',
          mimeType: 'application/pdf',
          sizeBytes: pdfQ2.byteLength,
          bytes: pdfQ2,
          base64Data: bytesToBase64(pdfQ2),
        },
      ],
    },
    {
      questionId: 'q3',
      attachments: [
        {
          id: 'a3',
          fileName: 'q3.pdf',
          mimeType: 'application/pdf',
          sizeBytes: pdfQ3.byteLength,
          bytes: pdfQ3,
          base64Data: bytesToBase64(pdfQ3),
        },
      ],
    },
  ]);

  assert.ok(merged.mergedPdfBytes);
  assert.equal(merged.totalPages, 9);
  assert.equal(await inspectPdfPageCount(merged.mergedPdfBytes!), 9);
  assert.deepEqual(merged.pageRangesByQuestionId, {
    q1: { startPage: 1, endPage: 3, label: '1-3' },
    q2: { startPage: 4, endPage: 5, label: '4-5' },
    q3: { startPage: 6, endPage: 9, label: '6-9' },
  });
});
