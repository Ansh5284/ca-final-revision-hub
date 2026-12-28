import test from 'node:test';
import assert from 'node:assert/strict';
import type { DescriptiveTestPaper, EncryptedVaultEntryMeta } from '../types/archive';
import {
  buildPreparedAttachmentsFromDecrypted,
  findCatalogQuestionById,
  findMatchingVaultEntryForQuestion,
  normalizeVaultQuestionKey,
} from './descriptiveVaultHydration';

function makeVaultEntry(
  overrides: Partial<EncryptedVaultEntryMeta>,
): EncryptedVaultEntryMeta {
  return {
    id: 'vault_1',
    ownerId: 'user_1',
    ownerEmailHash: 'abc',
    subjectId: 'fr',
    questionId: 'fr_2026_q1a',
    mode: 'pdf',
    encryptionAlgo: 'AES-256-GCM-WRAPPED',
    saltHex: '00'.repeat(16),
    payloadIvHex: '11'.repeat(12),
    encryptedPayload: 'AAAA',
    chunkCount: 2,
    totalCipherBytes: 450_000,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

test('findMatchingVaultEntryForQuestion matches sanitized IDs and prioritizes newest saved PDF/image entry', () => {
  const rawQuestionId = 'fr:2026-12-21/Q1(a)';
  const safeId = normalizeVaultQuestionKey(rawQuestionId);
  assert.equal(safeId, 'fr_2026-12-21_Q1_a_');

  const entries: EncryptedVaultEntryMeta[] = [
    makeVaultEntry({
      id: 'older_pdf',
      questionId: safeId,
      mode: 'pdf',
      chunkCount: 2,
      createdAtMs: 1000,
    }),
    makeVaultEntry({
      id: 'newer_typed',
      questionId: safeId,
      mode: 'typed',
      chunkCount: 0,
      createdAtMs: 2000,
    }),
    makeVaultEntry({
      id: 'newest_pdf',
      questionId: safeId,
      mode: 'pdf',
      chunkCount: 3,
      createdAtMs: 3000,
    }),
    makeVaultEntry({
      id: 'images_entry',
      questionId: safeId,
      mode: 'images',
      chunkCount: 2,
      createdAtMs: 2500,
    }),
  ];

  // Default lookup prefers the newest saved file entry
  assert.equal(findMatchingVaultEntryForQuestion(entries, rawQuestionId)?.id, 'newest_pdf');

  // Explicit preferredMode='images' finds the saved images entry
  assert.equal(
    findMatchingVaultEntryForQuestion(entries, rawQuestionId, 'images')?.id,
    'images_entry',
  );

  // Explicit preferredMode='pdf' ignores typed-only entries when no file exists
  const typedOnly = [
    makeVaultEntry({ id: 'only_typed', questionId: safeId, mode: 'typed', chunkCount: 0 }),
  ];
  assert.equal(findMatchingVaultEntryForQuestion(typedOnly, rawQuestionId, 'pdf'), null);
  assert.equal(findMatchingVaultEntryForQuestion(typedOnly, rawQuestionId)?.id, 'only_typed');
});

test('findCatalogQuestionById restores full question with rubric and suggestedAnswer from test catalog', () => {
  const tests: DescriptiveTestPaper[] = [
    {
      testId: 'test_fr_1',
      subjectId: 'fr',
      subjectName: 'Financial Reporting',
      title: 'FR Mock Test',
      publishedDate: '2026-12-21',
      totalMarks: 20,
      timeAllowedMinutes: 50,
      totalQuestions: 1,
      sourceLabel: 'FR Mock',
      questions: [
        {
          id: 'fr:2026-12-21/Q1(a)',
          subjectId: 'fr',
          subjectName: 'Financial Reporting',
          chapter: 'Ind AS 2',
          standardRef: 'Ind AS 2',
          questionNo: 'Q1(a)',
          questionRef: 'Q1(a)',
          marks: 6,
          recommendedMinutes: 15,
          title: 'Inventory NRV Write-down',
          prompt: 'Calculate NRV and write-down under Ind AS 2.',
          expectedKeyPoints: ['NRV = Estimated Selling Price - Costs to complete & sell'],
          markingScheme: [{ step_no: 1, component: 'NRV formula', marks: 2 }],
        },
      ],
    },
  ];

  const found = findCatalogQuestionById(tests, 'fr_2026-12-21_Q1_a_');
  assert.ok(found);
  assert.equal(found.id, 'fr:2026-12-21/Q1(a)');
  assert.equal(found.expectedKeyPoints.length, 1);
  assert.equal(found.markingScheme?.[0]?.marks, 2);
});

test('buildPreparedAttachmentsFromDecrypted creates base64-ready PDF and image attachments with vault origin', () => {
  const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]); // "%PDF-1.7"
  const imgBytes = new Uint8Array([255, 216, 255, 224]);

  const prepared = buildPreparedAttachmentsFromDecrypted(
    [
      { fileName: 'my-answer.pdf', mimeType: 'application/pdf', bytes: pdfBytes },
      { fileName: 'page-1.jpg', mimeType: 'image/jpeg', bytes: imgBytes },
    ],
    'vault_abc',
    {
      savedAtIso: '2026-12-27T10:00:00.000Z',
      createObjectUrl: () => 'blob:mock-preview',
    },
  );

  assert.equal(prepared.length, 2);
  assert.equal(prepared[0].fileName, 'my-answer.pdf');
  assert.equal(prepared[0].mimeType, 'application/pdf');
  assert.equal(prepared[0].sizeBytes, pdfBytes.byteLength);
  assert.equal(prepared[0].base64Data, 'JVBERi0xLjc=');
  assert.equal(prepared[0].previewUrl, undefined);
  assert.equal(prepared[0].sourceVaultEntryId, 'vault_abc');
  assert.equal(prepared[0].savedAtIso, '2026-12-27T10:00:00.000Z');

  assert.equal(prepared[1].fileName, 'page-1.jpg');
  assert.equal(prepared[1].previewUrl, 'blob:mock-preview');
  assert.equal(prepared[1].sourceVaultEntryId, 'vault_abc');
});
