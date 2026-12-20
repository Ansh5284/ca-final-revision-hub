import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalQuestionKey,
  buildQuestionKeyForMcq,
  QUESTION_REVIEW_LIMITS,
  sortQuestionReportsForAdmin,
  validateQuestionRemarkInput,
  validateQuestionReportInput,
} from './quizReviewValidation';
import type { McqQuestion, QuizQuestionReportRecord } from '../types/archive';

test('buildCanonicalQuestionKey matches identically across Date-wise, Chapter, and Random quiz IDs', () => {
  const dateModeQuestion: McqQuestion = {
    id: 'Q5',
    questionNo: 'Q5',
    marks: 2,
    chapter: 'Ind AS 115',
    standardRef: 'Ind AS 115',
    question: 'Test stem',
    options: ['A', 'B', 'C', 'D'],
    correctOptionIndex: 0,
    explanation: 'Test',
    sourceQuizDate: '2026-12-10',
  };

  const randomModeQuestion: McqQuestion = {
    ...dateModeQuestion,
    id: '2026-12-10__Q5',
  };

  const noQuestionNoFallback: McqQuestion = {
    ...randomModeQuestion,
    questionNo: undefined,
  };

  const k1 = buildQuestionKeyForMcq(dateModeQuestion, 'fr', '2026-12-10');
  const k2 = buildQuestionKeyForMcq(randomModeQuestion, 'fr', '2026-12-15');
  const k3 = buildQuestionKeyForMcq(noQuestionNoFallback, 'fr', '2026-12-15');

  assert.equal(k1, 'fr__2026-12-10__Q5');
  assert.equal(k2, k1);
  assert.equal(k3, k1);
  assert.match(k1, /^[a-zA-Z0-9_-]+$/);
});

test('validateQuestionReportInput rejects too-short concerns and sanitizes valid reports within blueprint limits', () => {
  const bad = validateQuestionReportInput({
    questionKey: 'fr__2026-12-10__Q5',
    subjectId: 'fr',
    quizDate: '2026-12-10',
    questionNo: 'Q5',
    questionSnippet: 'What is the treatment under Ind AS 115?',
    standardRef: 'Ind AS 115',
    issueCategory: 'wrong_answer',
    concernText: 'Wrong!',
    reporterName: 'Riya Sharma',
  });
  assert.equal(bad.valid, false);

  const ok = validateQuestionReportInput({
    questionKey: 'fr__2026-12-10__Q5',
    subjectId: 'fr',
    quizDate: '2026-12-10',
    questionNo: 'Q5',
    questionSnippet: 'A'.repeat(300),
    standardRef: 'Ind AS 115',
    issueCategory: 'wrong_answer',
    concernText: 'Option B should be correct per Ind AS 115 para 56 variable consideration constraint.',
    reporterName: 'Riya Sharma',
  });
  assert.equal(ok.valid, true);
  assert.ok(ok.sanitized);
  assert.ok(ok.sanitized.questionSnippet.length <= QUESTION_REVIEW_LIMITS.questionSnippetMax);
});

test('validateQuestionRemarkInput clears creditedUserName on admin_custom mode and enforces length bounds', () => {
  const custom = validateQuestionRemarkInput({
    questionKey: 'fr__2026-12-10__Q5',
    subjectId: 'fr',
    quizDate: '2026-12-10',
    questionNo: 'Q5',
    questionSnippet: 'Stem',
    remarkType: 'answer_correction',
    remarkText: 'ICAI Study Module treats Option B as correct due to para 56 constraint.',
    sourceMode: 'admin_custom',
    creditedUserName: 'ShouldBeCleared',
    sourceReportId: 'rep_1',
    isActive: true,
  });
  assert.equal(custom.valid, true);
  assert.equal(custom.sanitized?.creditedUserName, '');

  const userVerified = validateQuestionRemarkInput({
    questionKey: buildCanonicalQuestionKey({
      subjectId: 'audit',
      quizDate: '2026-12-06',
      questionNo: 'Q2',
    }),
    subjectId: 'audit',
    quizDate: '2026-12-06',
    questionNo: 'Q2',
    questionSnippet: 'Audit stem',
    remarkType: 'exception',
    remarkText: 'Note: Under SA 701, KAM is mandatory for listed entities only.',
    sourceMode: 'user_verified',
    creditedUserName: 'Aarav Mehta',
    sourceReportId: 'rep_2',
    isActive: true,
  });
  assert.equal(userVerified.valid, true);
  assert.equal(userVerified.sanitized?.creditedUserName, 'Aarav Mehta');

  const tooShort = validateQuestionRemarkInput({
    questionKey: 'fr__2026-12-10__Q5',
    subjectId: 'fr',
    quizDate: '2026-12-10',
    questionNo: 'Q5',
    questionSnippet: 'Stem',
    remarkType: 'errata',
    remarkText: 'Fix',
    sourceMode: 'admin_modified',
    creditedUserName: '',
    isActive: true,
  });
  assert.equal(tooShort.valid, false);
});

test('sortQuestionReportsForAdmin puts pending reports first, then newest timestamps first', () => {
  const base: QuizQuestionReportRecord = {
    id: 'r1',
    questionKey: 'fr__2026-12-10__Q1',
    subjectId: 'fr',
    quizDate: '2026-12-10',
    questionNo: 'Q1',
    questionSnippet: 'Stem',
    standardRef: 'Ind AS 1',
    issueCategory: 'wrong_answer',
    concernText: 'Detailed concern text here.',
    reporterId: 'u1',
    reporterName: 'Student A',
    status: 'accepted',
    adminResolutionNote: '',
    createdAtMs: 3000,
    updatedAtMs: 3000,
  };

  const sorted = sortQuestionReportsForAdmin([
    base,
    { ...base, id: 'r2', status: 'pending', createdAtMs: 1000 },
    { ...base, id: 'r3', status: 'pending', createdAtMs: 2500 },
    { ...base, id: 'r4', status: 'dismissed', createdAtMs: 5000 },
  ]);

  assert.deepEqual(
    sorted.map((r) => r.id),
    ['r3', 'r2', 'r1', 'r4'],
  );
});
