import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMultiStandardDescriptiveTest,
  buildRandomDescriptiveTest,
  buildSelectedQuestionsDescriptiveTest,
  buildStandardFilteredDescriptiveTest,
  clampStudioSplitPercent,
  computeDescriptiveTimerSeconds,
  extractDescriptiveTopics,
  formatTimerClock,
  getStudioSplitPresetPercent,
  parseDescriptiveTestJson,
  searchDescriptiveSubParts,
} from './descriptiveEngine';

const SAMPLE_JSON_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/2026-12-21_FR_Descriptive_Test_759e983b.json',
);

test('parses the real attached 2026-12-21 FR Integrated Descriptive Test JSON cleanly', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const paper = parseDescriptiveTestJson(raw, 'Sample FR Test', {
    subjectId: 'fr',
    fileName: '2026-12-21_FR_Descriptive_Test.json',
  });

  assert.ok(paper, 'Paper should parse without error');
  assert.equal(paper.publishedDate, '2026-12-21');
  assert.equal(paper.totalMarks, 70);
  assert.equal(paper.timeAllowedMinutes, 126);
  assert.equal(paper.totalQuestions, 5);
  assert.equal(paper.questions.length, 12);

  const q1a = paper.questions[0];
  assert.equal(q1a.questionNo, 'Q1');
  assert.equal(q1a.questionRef, 'Q1(a)');
  assert.equal(q1a.marks, 10);
  assert.ok(q1a.commonScenario?.includes('Vindhya Infra Ltd.'));
  assert.ok(q1a.markingRubric?.mandatory_steps_for_ai_analysis?.length);
  assert.ok(q1a.markingRubric?.nil_item_and_trap_checks?.length);
  assert.ok(q1a.suggestedAnswer?.working_notes?.length);
});

test('computeDescriptiveTimerSeconds uses JSON duration for full tests and 2.5 min/mark for single/selected questions', () => {
  // Full test from JSON (126 min)
  assert.equal(
    computeDescriptiveTimerSeconds({
      selectedMarks: 70,
      testTimeMinutes: 126,
      isFullTest: true,
    }),
    126 * 60,
  );

  // Single 10-mark question -> 25 mins = 1500s
  assert.equal(
    computeDescriptiveTimerSeconds({
      selectedMarks: 10,
      testTimeMinutes: 126,
      isFullTest: false,
    }),
    1500,
  );

  // Single 4-mark sub-part -> 10 mins = 600s
  assert.equal(
    computeDescriptiveTimerSeconds({
      selectedMarks: 4,
      isFullTest: false,
    }),
    600,
  );

  assert.equal(formatTimerClock(126 * 60), '2:06:00');
  assert.equal(formatTimerClock(1500), '25:00');
});

test('extractDescriptiveTopics, searchDescriptiveSubParts, standard filter, and random mix work across tests', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const paper = parseDescriptiveTestJson(raw, 'Sample FR Test', { subjectId: 'fr' });
  assert.ok(paper);

  const topics = extractDescriptiveTopics([paper]);
  assert.ok(topics.some((t) => t.topic === 'Ind AS 103'));
  assert.ok(topics.some((t) => t.topic === 'Ind AS 116'));

  const indAs116Hits = searchDescriptiveSubParts([paper], 'Ind AS 116');
  assert.equal(indAs116Hits.length, 1);
  assert.equal(indAs116Hits[0].questionRef, 'Q2(b)');

  const filtered = buildStandardFilteredDescriptiveTest([paper], 'Ind AS 12', 'fr');
  assert.ok(filtered);
  assert.equal(filtered.questions.length, 2); // Q1(a) and Q1(b)
  assert.equal(filtered.timeAllowedMinutes, Math.round(filtered.totalMarks * 2.5));

  const deterministicRng = () => 0.25;
  const randomTest = buildRandomDescriptiveTest([paper], 'fr', 3, deterministicRng);
  assert.ok(randomTest);
  assert.equal(randomTest.questions.length, 3);
  assert.equal(randomTest.mode, 'random');
  assert.equal(randomTest.timeAllowedMinutes, Math.round(randomTest.totalMarks * 2.5));
});

test('buildMultiStandardDescriptiveTest merges multiple chapters without duplicating overlapping sub-parts', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const paper = parseDescriptiveTestJson(raw, 'Sample FR Test', { subjectId: 'fr' });
  assert.ok(paper);

  // Ind AS 103 + Ind AS 12 overlap on Q1(a) & Q1(b); Ind AS 116 adds Q2(b)
  const combined = buildMultiStandardDescriptiveTest(
    [paper],
    ['Ind AS 103', 'Ind AS 12', 'Ind AS 116'],
    'fr',
  );
  assert.ok(combined);
  const refs = combined.questions.map((q) => q.questionRef);
  assert.equal(new Set(combined.questions.map((q) => q.id)).size, combined.questions.length);
  assert.ok(refs.includes('Q1(a)'));
  assert.ok(refs.includes('Q1(b)'));
  assert.ok(refs.includes('Q2(b)'));
  assert.equal(combined.timeAllowedMinutes, Math.round(combined.totalMarks * 2.5));

  assert.equal(buildMultiStandardDescriptiveTest([paper], [], 'fr'), null);
});

test('buildSelectedQuestionsDescriptiveTest creates an ordered multi-question paper with 2.5 min/mark timer', () => {
  const raw = fs.readFileSync(SAMPLE_JSON_PATH, 'utf8');
  const paper = parseDescriptiveTestJson(raw, 'Sample FR Test', { subjectId: 'fr' });
  assert.ok(paper);

  const q0 = paper.questions[0]; // Q1(a)
  const q3 = paper.questions[3]; // Q2(b)
  const q6 = paper.questions[6]; // Q4(a)

  const multi = buildSelectedQuestionsDescriptiveTest([paper], [q6.id, q0.id, q3.id, q0.id], 'fr');
  assert.ok(multi);
  assert.equal(multi.mode, 'selected');
  assert.equal(multi.questions.length, 3);
  assert.deepEqual(
    multi.questions.map((q) => q.id),
    [q0.id, q3.id, q6.id],
  );
  const expectedMarks = q0.marks + q3.marks + q6.marks;
  assert.equal(multi.totalMarks, expectedMarks);
  assert.equal(multi.timeAllowedMinutes, Math.round(expectedMarks * 2.5));

  // Single selection collapses cleanly to single mode
  const single = buildSelectedQuestionsDescriptiveTest([paper], [q3.id], 'fr');
  assert.ok(single);
  assert.equal(single.mode, 'single');
  assert.equal(single.questions.length, 1);
});

test('clampStudioSplitPercent and getStudioSplitPresetPercent stay within usable bounds', () => {
  assert.equal(clampStudioSplitPercent(-10), 10);
  assert.equal(clampStudioSplitPercent(120), 94);
  assert.equal(clampStudioSplitPercent(52.36), 52.4);
  assert.equal(getStudioSplitPresetPercent('question', 'vertical'), 92);
  assert.equal(getStudioSplitPresetPercent('balanced', 'vertical'), 38);
  assert.equal(getStudioSplitPresetPercent('canvas', 'vertical'), 14);
  assert.equal(getStudioSplitPresetPercent('balanced', 'horizontal'), 44);
});
