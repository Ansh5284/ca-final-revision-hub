import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildChapterQuiz,
  buildRandomQuiz,
  evaluateMcqQuiz,
  extractQuizTopics,
  parseQuizJson,
  reconstructQuizFromQuestionIds,
} from './quizEngine';
import { buildCalendarMonthGrid, getInitialCalendarMonth } from './quizCalendar';
import { prepareQuizAttemptPayload } from './quizAttemptValidation';
import { SEED_QUIZZES } from '../data/seedQuizzes';

const SAMPLE_JSON_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/2026-12-10_IndAS_Quiz_b6fb4659.json',
);

test('parseQuizJson parses the real 40-question weekly case-study JSON attachment accurately', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const parsed = parseQuizJson(raw, 'Drive · 2026-12-10_IndAS_Quiz.json', {
    subjectId: 'fr',
    fileName: '2026-12-10_IndAS_Quiz.json',
  });

  assert.ok(parsed !== null);
  assert.equal(parsed.subjectId, 'fr');
  assert.equal(parsed.publishedDate, '2026-12-10');
  assert.equal(parsed.questions.length, 40);
  assert.equal(parsed.structureSummary?.caseStudies, 6);
  assert.equal(parsed.structureSummary?.caseStudyMcqs, 36);
  assert.equal(parsed.structureSummary?.standaloneMcqs, 4);
  assert.equal(parsed.carveOutsTested?.length, 9);

  // Verify Q1 has full CS1 scenario and mapped option B (index 1)
  const q1 = parsed.questions[0];
  assert.equal(q1.questionNo, 'Q1');
  assert.equal(q1.questionType, 'case_study');
  assert.equal(q1.caseStudyId, 'CS1');
  assert.ok(q1.caseScenario && q1.caseScenario.includes('Apex Tech Solutions Ltd.'));
  assert.equal(q1.options.length, 4);
  assert.equal(q1.correctOptionIndex, 1); // B
  assert.ok(q1.explanation.includes('₹250 lakhs'));

  // Verify Q13 is flagged as a Carve-Out question
  const q13 = parsed.questions.find((q) => q.questionNo === 'Q13');
  assert.ok(q13);
  assert.equal(q13.isCarveOutTested, true);

  // Verify Q37..Q40 are standalone questions
  const q37 = parsed.questions.find((q) => q.questionNo === 'Q37');
  assert.ok(q37);
  assert.equal(q37.questionType, 'standalone');
  assert.equal(q37.standardRef, 'Ind AS 105');
});

test('parseQuizJson validates legacy flat JSON quiz and rejects malformed payloads', () => {
  const valid = parseQuizJson(
    JSON.stringify({
      quizId: 'fr-daily-2026-11-24',
      title: 'Ind AS 115 Deep Diagnostic',
      subjectId: 'fr',
      subjectName: 'Financial Reporting',
      publishedDate: '2026-11-24',
      frequency: 'daily',
      totalMarks: 100,
      durationMinutes: 60,
      questions: [
        {
          id: 'q1',
          marks: 50,
          chapter: 'Chapter 1: Ind AS 115',
          standardRef: 'Ind AS 115',
          question: 'When is variable consideration included in the transaction price?',
          options: [
            'Always',
            'Only when highly probable no significant reversal occurs',
            'Never',
            'At year end only',
          ],
          correctOptionIndex: 1,
          explanation: 'Per Ind AS 115 para 56.',
        },
        {
          id: 'q2',
          marks: 50,
          chapter: 'Chapter 1: Ind AS 115',
          standardRef: 'Ind AS 115',
          question: 'Which step allocates the transaction price to performance obligations?',
          options: ['Step 2', 'Step 3', 'Step 4', 'Step 5'],
          correctOptionIndex: 2,
          explanation: 'Step 4 allocates transaction price.',
        },
      ],
    }),
  );

  assert.ok(valid !== null);
  assert.equal(valid.questions.length, 2);
  assert.equal(valid.totalMarks, 100);

  // Malformed inputs safely return null
  assert.equal(parseQuizJson('{broken json'), null);
  assert.equal(parseQuizJson({ questions: [] }), null);
});

test('buildChapterQuiz and buildRandomQuiz mix across dates while keeping case scenarios intact', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const dec10Quiz = parseQuizJson(raw, 'Sample', { subjectId: 'fr' });
  assert.ok(dec10Quiz);

  const frQuizzes = [dec10Quiz, ...SEED_QUIZZES.filter((q) => q.subjectId === 'fr')];

  // Topic extraction
  const { topics, carveOutCount, totalQuestionPool } = extractQuizTopics(frQuizzes);
  assert.equal(totalQuestionPool, 45); // 40 + 5
  assert.equal(carveOutCount, 9);
  const indAs115 = topics.find((t) => t.topic === 'Ind AS 115');
  assert.ok(indAs115);
  assert.equal(indAs115.questionCount, 7); // 5 from Dec 10 + 2 from Dec 03

  // Chapter quiz for Ind AS 115 across both dates
  const chapterQuiz = buildChapterQuiz(frQuizzes, {
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    selectedTopics: ['Ind AS 115'],
  });
  assert.ok(chapterQuiz);
  assert.equal(chapterQuiz.mode, 'chapter');
  assert.equal(chapterQuiz.questions.length, 7);
  const csQuestions = chapterQuiz.questions.filter((q) => q.questionType === 'case_study');
  assert.equal(csQuestions.length, 5);
  assert.ok(csQuestions.every((q) => Boolean(q.caseScenario)));

  // Carve-outs only quiz
  const carveOutQuiz = buildChapterQuiz(frQuizzes, {
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    selectedTopics: [],
    carveOutsOnly: true,
  });
  assert.ok(carveOutQuiz);
  assert.equal(carveOutQuiz.questions.length, 9);

  // Deterministic cross-date random quiz
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const randomQuiz = buildRandomQuiz(frQuizzes, {
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    questionCount: 15,
    rng,
  });
  assert.ok(randomQuiz);
  assert.equal(randomQuiz.mode, 'random');
  assert.equal(randomQuiz.questions.length, 15);
  const datesIncluded = new Set(randomQuiz.questions.map((q) => q.sourceQuizDate));
  assert.ok(datesIncluded.size >= 2, 'Random quiz should draw from multiple dates');

  // Reconstruct random quiz from saved questionIds
  const reconstructed = reconstructQuizFromQuestionIds(frQuizzes, {
    quizId: randomQuiz.quizId,
    quizTitle: randomQuiz.title,
    subjectId: 'fr',
    subjectName: 'Financial Reporting',
    quizDate: randomQuiz.publishedDate,
    mode: 'random',
    filterLabel: randomQuiz.filterLabel || '',
    questionIds: randomQuiz.questions.map((q) => q.id),
  });
  assert.ok(reconstructed);
  assert.equal(reconstructed.questions.length, 15);
});

test('buildCalendarMonthGrid highlights published quiz dates and saved attempts accurately', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const dec10Quiz = parseQuizJson(raw, 'Sample', { subjectId: 'fr' });
  assert.ok(dec10Quiz);

  const initial = getInitialCalendarMonth([dec10Quiz]);
  assert.deepEqual(initial, { year: 2026, monthIndex: 11 }); // December 2026

  const grid = buildCalendarMonthGrid(
    2026,
    11,
    [dec10Quiz],
    [
      {
        id: 'att1',
        userId: 'u1',
        quizId: dec10Quiz.quizId,
        quizTitle: dec10Quiz.title,
        subjectId: 'fr',
        quizDate: '2026-12-10',
        mode: 'date',
        filterLabel: '',
        status: 'completed',
        answers: { Q1: 1 },
        questionIds: ['Q1'],
        earnedMarks: 68,
        totalMarks: 80,
        correctCount: 34,
        attemptedCount: 40,
        totalQuestions: 40,
        percentage: 85,
        createdAtMs: 1000,
        updatedAtMs: 2000,
      },
    ],
    '2026-12-10',
  );

  const dec10Cell = grid.find((c) => c.isoDate === '2026-12-10');
  assert.ok(dec10Cell);
  assert.equal(dec10Cell.quizzes.length, 1);
  assert.equal(dec10Cell.latestCompletedAttempt?.percentage, 85);
});

test('evaluateMcqQuiz and prepareQuizAttemptPayload enforce blueprint invariants', () => {
  const quiz = SEED_QUIZZES[0];
  const evaluation = evaluateMcqQuiz(quiz, { 'fr-q1': 2, 'fr-q2': 0 });
  assert.equal(evaluation.earnedMarks, 2);
  assert.equal(evaluation.totalMarks, 10);
  assert.equal(evaluation.percentage, 20);
  assert.equal(evaluation.correctCount, 1);
  assert.equal(evaluation.attemptedCount, 2);

  // Valid completed payload
  const prepared = prepareQuizAttemptPayload({
    userId: 'user_abc123',
    quiz,
    answers: { 'fr-q1': 2, 'fr-q2': 0, unknown_q: 1 },
    status: 'completed',
    evaluation,
  });
  assert.equal(prepared.valid, true);
  assert.ok(prepared.payload);
  assert.equal(Object.keys(prepared.payload.answers).length, 2); // unknown_q stripped
  assert.equal(prepared.payload.percentage, 20);

  // Invalid user ID rejected
  const badUser = prepareQuizAttemptPayload({
    userId: '../bad/uid',
    quiz,
    answers: {},
    status: 'in_progress',
  });
  assert.equal(badUser.valid, false);
});
