import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAPTER_SUGGESTION_LIMITS,
  sanitizeAuthorName,
  sanitizeChapterKey,
  validateChapterSuggestionInput,
} from './chapterSuggestionValidation.ts';

describe('chapterSuggestionValidation', () => {
  it('sanitizes chapter keys into Firestore-safe IDs', () => {
    assert.equal(sanitizeChapterKey('ch-15: Ind AS 115 / Revenue'), 'ch-15_Ind_AS_115_Revenue');
    assert.equal(sanitizeChapterKey('   '), 'general_chapter');
    assert.ok(sanitizeChapterKey('a'.repeat(200)).length <= CHAPTER_SUGGESTION_LIMITS.chapterKeyMax);
  });

  it('sanitizes blank and overly long author names', () => {
    assert.equal(sanitizeAuthorName(''), 'CA Final Student');
    assert.equal(sanitizeAuthorName(null), 'CA Final Student');
    assert.equal(
      sanitizeAuthorName('X'.repeat(120)).length,
      CHAPTER_SUGGESTION_LIMITS.authorNameMax,
    );
  });

  it('accepts valid chapter suggestion inputs', () => {
    const res = validateChapterSuggestionInput({
      subjectId: 'fr',
      chapterKey: 'fr-ch-15',
      chapterTitle: 'Revenue from Contracts with Customers (Ind AS 115)',
      suggestionCategory: 'audio_request',
      suggestionText: 'Please add a short audio overview covering principal vs agent indicators.',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.normalized.chapterKey, 'fr-ch-15');
      assert.equal(res.normalized.suggestionCategory, 'audio_request');
    }
  });

  it('rejects too-short or overly long suggestion text', () => {
    const tooShort = validateChapterSuggestionInput({
      subjectId: 'audit',
      chapterKey: 'audit-ch-1',
      chapterTitle: 'Quality Control',
      suggestionCategory: 'correction',
      suggestionText: 'Fix it',
    });
    assert.equal(tooShort.ok, false);

    const tooLong = validateChapterSuggestionInput({
      subjectId: 'idt',
      chapterKey: 'idt-ch-2',
      chapterTitle: 'Supply under GST',
      suggestionCategory: 'missing_topic',
      suggestionText: 'A'.repeat(CHAPTER_SUGGESTION_LIMITS.suggestionMax + 1),
    });
    assert.equal(tooLong.ok, false);
  });
});
