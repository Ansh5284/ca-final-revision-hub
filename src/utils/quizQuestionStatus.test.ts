import test from 'node:test';
import assert from 'node:assert/strict';
import type { McqQuiz, QuizAttemptRecord } from '../types/archive';
import { buildChapterQuiz, buildRandomQuiz } from './quizEngine';
import {
  buildQuizQuestionStatusMap,
  canonicalizeQuizQuestionId,
  countQuizQuestionsByStatus,
  filterQuizQuestionsByStatus,
  resolveQuizForSavedAttempt,
} from './quizQuestionStatus';

function makeSampleQuizzes(): McqQuiz[] {
  return [
    {
      quizId: 'fr_2026_12_21',
      title: 'FR Weekly Quiz (21 Dec 2026)',
      subjectId: 'fr',
      subjectName: 'Financial Reporting',
      publishedDate: '2026-12-21',
      frequency: 'weekly',
      mode: 'date',
      totalMarks: 6,
      durationMinutes: 10,
      sourceLabel: 'Drive',
      questions: [
        {
          id: 'Q1',
          questionNo: 'Q1',
          marks: 2,
          chapter: 'Ind AS 115',
          standardRef: 'Ind AS 115',
          question: 'Revenue recognition step 1?',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 0,
          explanation: 'Identify contract.',
          sourceQuizDate: '2026-12-21',
        },
        {
          id: 'Q2',
          questionNo: 'Q2',
          marks: 2,
          chapter: 'Ind AS 115',
          standardRef: 'Ind AS 115',
          question: 'Variable consideration constraint?',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 1,
          explanation: 'Highly probable no significant reversal.',
          sourceQuizDate: '2026-12-21',
        },
        {
          id: 'Q3',
          questionNo: 'Q3',
          marks: 2,
          chapter: 'Ind AS 116',
          standardRef: 'Ind AS 116',
          question: 'Lease liability initial measurement?',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 2,
          explanation: 'Present value of lease payments.',
          sourceQuizDate: '2026-12-21',
        },
      ],
    },
    {
      quizId: 'fr_2026_12_28',
      title: 'FR Weekly Quiz (28 Dec 2026)',
      subjectId: 'fr',
      subjectName: 'Financial Reporting',
      publishedDate: '2026-12-28',
      frequency: 'weekly',
      mode: 'date',
      totalMarks: 4,
      durationMinutes: 10,
      sourceLabel: 'Drive',
      questions: [
        {
          id: 'Q1',
          questionNo: 'Q1',
          marks: 2,
          chapter: 'Ind AS 115',
          standardRef: 'Ind AS 115',
          question: 'Principal vs agent control indicator?',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 0,
          explanation: 'Inventory risk and pricing discretion.',
          sourceQuizDate: '2026-12-28',
        },
        {
          id: 'Q2',
          questionNo: 'Q2',
          marks: 2,
          chapter: 'Ind AS 116',
          standardRef: 'Ind AS 116',
          question: 'Short-term lease exemption threshold?',
          options: ['A', 'B', 'C', 'D'],
          correctOptionIndex: 3,
          explanation: '12 months or less with no purchase option.',
          sourceQuizDate: '2026-12-28',
        },
      ],
    },
  ];
}

test('canonicalizeQuizQuestionId aligns date-quiz IDs and chapter/random scoped IDs', () => {
  assert.equal(canonicalizeQuizQuestionId('Q1', '2026-12-21'), '20261221_Q1');
  assert.equal(canonicalizeQuizQuestionId('20261221_Q1'), '20261221_Q1');
  assert.equal(canonicalizeQuizQuestionId('20261221_Q1', '2026-12-28'), '20261221_Q1');
});

test('buildQuizQuestionStatusMap tracks submitted, saved_draft (from any quiz), and unanswered across modes', () => {
  const attempts: QuizAttemptRecord[] = [
    // Date-wise submitted attempt answering Q1 on 2026-12-21 (leaving Q2 & Q3 blank)
    {
      id: 'att_date_completed',
      userId: 'u1',
      quizId: 'fr_2026_12_21',
      quizTitle: 'FR Weekly Quiz (21 Dec 2026)',
      subjectId: 'fr',
      quizDate: '2026-12-21',
      mode: 'date',
      filterLabel: '',
      status: 'completed',
      answers: { Q1: 0 },
      questionIds: ['Q1', 'Q2', 'Q3'],
      earnedMarks: 2,
      totalMarks: 6,
      correctCount: 1,
      attemptedCount: 1,
      totalQuestions: 3,
      percentage: 33,
      createdAtMs: 1000,
      updatedAtMs: 1000,
    },
    // Different random/chapter quiz draft that saved an answer for 20261221_Q2 (not submitted!)
    {
      id: 'att_chapter_draft',
      userId: 'u1',
      quizId: 'chapter_fr_1735450000',
      quizTitle: 'Financial Reporting — Ind AS 115',
      subjectId: 'fr',
      quizDate: '2026-12-29',
      mode: 'chapter',
      filterLabel: 'Ind AS 115',
      status: 'in_progress',
      answers: { '20261221_Q2': 1 },
      questionIds: ['20261221_Q1', '20261221_Q2', '20261228_Q1'],
      earnedMarks: 0,
      totalMarks: 6,
      correctCount: 0,
      attemptedCount: 1,
      totalQuestions: 3,
      percentage: 0,
      createdAtMs: 2000,
      updatedAtMs: 2000,
    },
  ];

  const statusMap = buildQuizQuestionStatusMap(attempts, 'fr');
  assert.equal(statusMap['20261221_Q1']?.status, 'submitted');
  assert.equal(statusMap['20261221_Q2']?.status, 'saved_draft');
  assert.equal(statusMap['20261228_Q1'], undefined);

  const quizzes = makeSampleQuizzes();
  const chapterAll = buildChapterQuiz(quizzes, {
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    selectedTopics: ['Ind AS 115'],
  });
  assert.ok(chapterAll);

  const counts = countQuizQuestionsByStatus(chapterAll.questions, statusMap);
  assert.deepEqual(counts, {
    total: 3,
    unanswered: 1, // 20261228_Q1
    saved_draft: 1, // 20261221_Q2 (saved in draft, no submission yet)
    submitted: 1, // 20261221_Q1 (submitted in weekly quiz)
  });

  // Only unsaved/unanswered (filters out both submitted AND saved draft answers from other quizzes)
  const unsavedOnly = filterQuizQuestionsByStatus(chapterAll.questions, statusMap, {
    unanswered: true,
    saved_draft: false,
    submitted: false,
  });
  assert.deepEqual(
    unsavedOnly.map((q) => q.id),
    ['20261228_Q1'],
  );

  // Only submitted (reattempt mode)
  const submittedOnly = filterQuizQuestionsByStatus(chapterAll.questions, statusMap, {
    unanswered: false,
    saved_draft: false,
    submitted: true,
  });
  assert.deepEqual(
    submittedOnly.map((q) => q.id),
    ['20261221_Q1'],
  );
});

test('resolveQuizForSavedAttempt reconstructs saved chapter-wise and random drafts for Resume', () => {
  const quizzes = makeSampleQuizzes();
  const chapterDraft: QuizAttemptRecord = {
    id: 'u1_draft_chapter_fr_999',
    userId: 'u1',
    quizId: 'chapter_fr_999',
    quizTitle: 'Financial Reporting — Ind AS 115',
    subjectId: 'fr',
    quizDate: '2026-12-29',
    mode: 'chapter',
    filterLabel: 'Ind AS 115',
    status: 'in_progress',
    answers: { '20261228_Q1': 0 },
    questionIds: ['20261228_Q1', '20261221_Q1', '20261221_Q2'],
    earnedMarks: 0,
    totalMarks: 6,
    correctCount: 0,
    attemptedCount: 1,
    totalQuestions: 3,
    percentage: 0,
    createdAtMs: 5000,
    updatedAtMs: 5000,
  };

  const resolved = resolveQuizForSavedAttempt(quizzes, chapterDraft, 'Financial Reporting');
  assert.ok(resolved);
  assert.equal(resolved.quizId, 'chapter_fr_999');
  assert.equal(resolved.mode, 'chapter');
  assert.deepEqual(
    resolved.questions.map((q) => q.id),
    ['20261228_Q1', '20261221_Q1', '20261221_Q2'],
  );

  // Also verify buildChapterQuiz & buildRandomQuiz support questionPredicate filtering cleanly
  const onlyQ3 = buildChapterQuiz(quizzes, {
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    selectedTopics: ['Ind AS 116'],
    questionPredicate: (q) => q.id === '20261221_Q3',
  });
  assert.ok(onlyQ3);
  assert.deepEqual(
    onlyQ3.questions.map((q) => q.id),
    ['20261221_Q3'],
  );

  const randomFiltered = buildRandomQuiz(quizzes, {
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    questionCount: 5,
    questionPredicate: (q) => q.sourceQuizDate === '2026-12-28',
    rng: () => 0.5,
  });
  assert.ok(randomFiltered);
  assert.equal(randomFiltered.questions.length, 2);
});
