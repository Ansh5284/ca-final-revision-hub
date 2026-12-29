import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  DecryptedVaultPayload,
  DescriptiveQuestion,
  DescriptiveTestPaper,
  EncryptedVaultEntryMeta,
} from '../types/archive';
import {
  buildDescriptiveCalendarMonthGrid,
  buildQuestionStatusMap,
  countQuestionsByStatus,
  filterQuestionsByStatus,
  getInitialDescriptiveCalendarMonth,
  getQuestionStatusInfo,
  groupVaultEntriesByDate,
} from './descriptiveDashboard';

function makeQuestion(id: string, ref: string, marks = 6): DescriptiveQuestion {
  return {
    id,
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    chapter: 'Ind AS 116',
    standardRef: 'Ind AS 116 Leases',
    questionNo: 'Q1',
    questionRef: ref,
    marks,
    recommendedMinutes: Math.round(marks * 2.5),
    title: `Lease Modification ${ref}`,
    prompt: 'Calculate lease liability and ROU asset remeasurement.',
    expectedKeyPoints: ['Remeasure lease liability'],
    sourceTestDate: '2026-12-21',
  };
}

function makePaper(date: string, questions: DescriptiveQuestion[]): DescriptiveTestPaper {
  return {
    testId: `fr_${date}`,
    title: `FR Test ${date}`,
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    publishedDate: date,
    totalMarks: questions.reduce((s, q) => s + q.marks, 0),
    timeAllowedMinutes: 90,
    totalQuestions: questions.length,
    sourceLabel: 'Test JSON',
    questions,
  };
}

function makeVaultEntry(
  id: string,
  questionId: string,
  createdAtMs: number,
  mode: 'pdf' | 'typed' | 'images' = 'pdf',
): EncryptedVaultEntryMeta {
  return {
    id,
    ownerId: 'u1',
    ownerEmailHash: 'a'.repeat(64),
    subjectId: 'fr',
    questionId,
    mode,
    encryptionAlgo: 'AES-256-GCM-WRAPPED',
    saltHex: 'b'.repeat(32),
    payloadIvHex: 'c'.repeat(24),
    encryptedPayload: 'cipher_text_here_12345',
    chunkCount: mode === 'typed' ? 0 : 2,
    totalCipherBytes: mode === 'typed' ? 0 : 120000,
    createdAtMs,
    updatedAtMs: createdAtMs,
  };
}

function makePayload(questionId: string, withEval: boolean): DecryptedVaultPayload {
  return {
    questionId,
    questionTitle: `Title ${questionId}`,
    questionPrompt: 'Prompt',
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    maxMarks: 6,
    mode: 'pdf',
    attachmentsMeta: [],
    savedAt: '2026-12-21T10:00:00.000Z',
    evaluation: withEval
      ? {
          totalMarks: 6,
          awardedMarks: 4.5,
          overallSummary: 'Good working notes.',
          rubric: [],
        }
      : undefined,
  };
}

test('buildQuestionStatusMap accurately separates evaluated, saved_pending, and unanswered questions', () => {
  const q1 = makeQuestion('fr_2026_12_21_q1a', 'Q1(a)');
  const q2 = makeQuestion('fr_2026_12_21_q1b', 'Q1(b)');
  const q3 = makeQuestion('fr_2026_12_21_q2a', 'Q2(a)');

  const entries = [
    makeVaultEntry('v1', q1.id, 1000, 'pdf'),
    makeVaultEntry('v2', q2.id, 2000, 'pdf'),
  ];
  const decrypted: Record<string, DecryptedVaultPayload> = {
    v1: makePayload(q1.id, true),
    v2: makePayload(q2.id, false),
  };

  const statusMap = buildQuestionStatusMap(entries, decrypted);

  const s1 = getQuestionStatusInfo(q1.id, statusMap);
  assert.equal(s1.status, 'evaluated');
  assert.equal(s1.awardedMarks, 4.5);
  assert.equal(s1.totalMarks, 6);

  const s2 = getQuestionStatusInfo(q2.id, statusMap);
  assert.equal(s2.status, 'saved_pending');
  assert.equal(s2.awardedMarks, null);
  assert.equal(s2.hasAttachedFiles, true);

  const s3 = getQuestionStatusInfo(q3.id, statusMap);
  assert.equal(s3.status, 'unanswered');
  assert.equal(s3.entry, null);

  const counts = countQuestionsByStatus([q1, q2, q3], statusMap);
  assert.deepEqual(counts, { total: 3, unanswered: 1, saved_pending: 1, evaluated: 1 });

  const onlyUnanswered = filterQuestionsByStatus([q1, q2, q3], statusMap, {
    unanswered: true,
    saved_pending: false,
    evaluated: false,
  });
  assert.deepEqual(
    onlyUnanswered.map((q) => q.id),
    [q3.id],
  );

  const onlyPending = filterQuestionsByStatus([q1, q2, q3], statusMap, {
    unanswered: false,
    saved_pending: true,
    evaluated: false,
  });
  assert.deepEqual(
    onlyPending.map((q) => q.id),
    [q2.id],
  );
});

test('buildDescriptiveCalendarMonthGrid annotates test dates with evaluated, pending, and unanswered counts', () => {
  const q1 = makeQuestion('fr_2026_12_21_q1a', 'Q1(a)');
  const q2 = makeQuestion('fr_2026_12_21_q1b', 'Q1(b)');
  const q3 = makeQuestion('fr_2026_12_21_q2a', 'Q2(a)');
  const paper = makePaper('2026-12-21', [q1, q2, q3]);

  const initial = getInitialDescriptiveCalendarMonth([paper]);
  assert.deepEqual(initial, { year: 2026, monthIndex: 11 });

  const statusMap = buildQuestionStatusMap(
    [makeVaultEntry('v1', q1.id, 1000), makeVaultEntry('v2', q2.id, 2000)],
    { v1: makePayload(q1.id, true), v2: makePayload(q2.id, false) },
  );

  const cells = buildDescriptiveCalendarMonthGrid(2026, 11, [paper], statusMap, '2026-12-28');
  const dec21 = cells.find((c) => c.isoDate === '2026-12-21');
  assert.ok(dec21);
  assert.equal(dec21.totalQuestions, 3);
  assert.equal(dec21.evaluatedCount, 1);
  assert.equal(dec21.pendingCount, 1);
  assert.equal(dec21.unansweredCount, 1);
});

test('groupVaultEntriesByDate groups saved entries by test date and filters cleanly by status & subject', () => {
  const q1 = makeQuestion('fr_2026_12_21_q1a', 'Q1(a)');
  const q2 = makeQuestion('fr_2026_12_14_q1a', 'Q1(a)');
  const p1 = makePaper('2026-12-21', [q1]);
  const p2 = makePaper('2026-12-14', [q2]);

  const entries = [
    makeVaultEntry('v1', q1.id, 2000),
    makeVaultEntry('v2', q2.id, 1000),
    makeVaultEntry('v3', 'custom_fr_999', 3000, 'typed'),
  ];
  const decrypted: Record<string, DecryptedVaultPayload> = {
    v1: makePayload(q1.id, true),
    v2: makePayload(q2.id, false),
    v3: makePayload('custom_fr_999', false),
  };

  const allGroups = groupVaultEntriesByDate({
    entries,
    decryptedPayloadsById: decrypted,
    allTests: [p1, p2],
    subjectFilter: 'all',
    statusFilter: 'all',
  });

  assert.deepEqual(
    allGroups.map((g) => g.dateKey),
    ['2026-12-21', '2026-12-14', 'custom'],
  );
  assert.equal(allGroups[0].evaluatedCount, 1);
  assert.equal(allGroups[1].pendingCount, 1);

  const pendingOnly = groupVaultEntriesByDate({
    entries,
    decryptedPayloadsById: decrypted,
    allTests: [p1, p2],
    subjectFilter: 'fr',
    statusFilter: 'saved_pending',
  });
  assert.deepEqual(
    pendingOnly.map((g) => g.dateKey),
    ['2026-12-14', 'custom'],
  );
});
