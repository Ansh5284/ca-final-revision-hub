import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOUBT_LIMITS,
  filterAndSortDoubts,
  sanitizeDisplayName,
  validateDoubtInput,
  validateReplyInput,
  type DoubtRecord,
} from './doubtValidation';

test('sanitizeDisplayName strips emails and never leaks PII', () => {
  assert.equal(sanitizeDisplayName('Ansh Jain', 'anshj0762@gmail.com'), 'Ansh Jain');
  assert.equal(sanitizeDisplayName('student@example.com', 'student@example.com'), 'student');
  assert.equal(sanitizeDisplayName('', 'ca.aspirant_2026@gmail.com'), 'ca aspirant 2026');
  assert.equal(sanitizeDisplayName('', ''), 'CA Final Student');
  assert.ok(!sanitizeDisplayName('user@domain.com', 'user@domain.com').includes('@'));
});

test('validateDoubtInput enforces blueprint length boundaries and required fields', () => {
  const tooShort = validateDoubtInput({
    subjectId: 'fr',
    chapterTitle: 'A',
    standardTag: '',
    title: 'Short',
    body: 'Too brief',
  });
  assert.equal(tooShort.valid, false);
  assert.ok(tooShort.errors.chapterTitle);
  assert.ok(tooShort.errors.title);
  assert.ok(tooShort.errors.body);

  const valid = validateDoubtInput({
    subjectId: 'fr',
    chapterTitle: 'Ind AS 115 — Revenue from Contracts with Customers',
    standardTag: 'Ind AS 115',
    title: 'How to allocate discount across multiple performance obligations?',
    body: 'When a bundle includes 3 distinct obligations and only 2 are regularly sold together at a discount, how is Para 82 applied?',
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, {});

  const oversized = validateDoubtInput({
    subjectId: 'audit',
    chapterTitle: 'Chapter 4',
    standardTag: 'SA 315',
    title: 'Valid title over eight chars',
    body: 'x'.repeat(DOUBT_LIMITS.bodyMax + 10),
  });
  assert.equal(oversized.valid, false);
  assert.ok(oversized.errors.body);
});

test('validateReplyInput enforces min and max bounds', () => {
  assert.equal(validateReplyInput('ok').valid, false);
  assert.equal(validateReplyInput('Check Ind AS 115 Para 82 for discount allocation.').valid, true);
  assert.equal(validateReplyInput('a'.repeat(DOUBT_LIMITS.replyMax + 5)).valid, false);
});

test('filterAndSortDoubts filters by subject, status, and search query sorted newest first', () => {
  const base: Omit<DoubtRecord, 'id' | 'subjectId' | 'status' | 'title' | 'createdAtMs'> = {
    chapterTitle: 'Ind AS 115 Revenue',
    standardTag: 'Ind AS 115',
    body: 'Detailed explanation of variable consideration constraint.',
    authorId: 'u1',
    authorName: 'Riya',
    replyCount: 1,
    lastReplyId: 'r1',
    visibility: 'public',
    updatedAtMs: 1000,
  };

  const doubts: DoubtRecord[] = [
    { ...base, id: 'd1', subjectId: 'fr', status: 'open', title: 'Older FR doubt', createdAtMs: 100 },
    { ...base, id: 'd2', subjectId: 'fr', status: 'resolved', title: 'Newer FR resolved', createdAtMs: 300 },
    { ...base, id: 'd3', subjectId: 'audit', status: 'open', title: 'SA 315 risk doubt', standardTag: 'SA 315', createdAtMs: 200 },
  ];

  const frOnly = filterAndSortDoubts(doubts, { subjectFilter: 'fr', statusFilter: 'all', searchQuery: '' });
  assert.deepEqual(frOnly.map((d) => d.id), ['d2', 'd1']);

  const openOnly = filterAndSortDoubts(doubts, { subjectFilter: 'all', statusFilter: 'open', searchQuery: '' });
  assert.deepEqual(openOnly.map((d) => d.id), ['d3', 'd1']);

  const saQuery = filterAndSortDoubts(doubts, { subjectFilter: 'all', statusFilter: 'all', searchQuery: 'SA 315' });
  assert.deepEqual(saQuery.map((d) => d.id), ['d3']);
});
