import type { ChapterSuggestionCategory, SubjectId } from '../types/archive';

export const CHAPTER_SUGGESTION_LIMITS = {
  chapterKeyMax: 128,
  chapterTitleMin: 2,
  chapterTitleMax: 160,
  suggestionMin: 8,
  suggestionMax: 2000,
  authorNameMax: 80,
} as const;

export const ALLOWED_SUGGESTION_SUBJECTS: readonly SubjectId[] = [
  'fr',
  'afm',
  'audit',
  'dt',
  'idt',
] as const;

export const ALLOWED_SUGGESTION_CATEGORIES: readonly ChapterSuggestionCategory[] = [
  'missing_topic',
  'correction',
  'more_examples',
  'audio_request',
  'other',
] as const;

export const CHAPTER_SUGGESTION_CATEGORY_LABELS: Record<ChapterSuggestionCategory, string> = {
  missing_topic: 'Missing Topic / Amendment',
  correction: 'Correction / Typo',
  more_examples: 'More Examples / Questions',
  audio_request: 'Audio / Visual Request',
  other: 'Other Suggestion',
};

/**
 * Normalizes a chapterKey into a Firestore rule-safe identifier matching ^[a-zA-Z0-9_-]{1,128}$.
 */
export function sanitizeChapterKey(rawKey: string): string {
  const cleaned = rawKey
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, CHAPTER_SUGGESTION_LIMITS.chapterKeyMax);
  return cleaned || 'general_chapter';
}

export function sanitizeAuthorName(rawName: string | null | undefined): string {
  const trimmed = (rawName || '').trim().slice(0, CHAPTER_SUGGESTION_LIMITS.authorNameMax);
  return trimmed || 'CA Final Student';
}

export interface ChapterSuggestionDraft {
  subjectId: SubjectId;
  chapterKey: string;
  chapterTitle: string;
  suggestionCategory: ChapterSuggestionCategory;
  suggestionText: string;
}

export function validateChapterSuggestionInput(
  input: ChapterSuggestionDraft,
): { ok: true; normalized: ChapterSuggestionDraft } | { ok: false; error: string } {
  if (!ALLOWED_SUGGESTION_SUBJECTS.includes(input.subjectId)) {
    return { ok: false, error: 'Please choose a valid CA Final subject.' };
  }

  if (!ALLOWED_SUGGESTION_CATEGORIES.includes(input.suggestionCategory)) {
    return { ok: false, error: 'Please choose a valid suggestion category.' };
  }

  const chapterKey = sanitizeChapterKey(input.chapterKey);
  const chapterTitle = input.chapterTitle.trim().slice(0, CHAPTER_SUGGESTION_LIMITS.chapterTitleMax);
  if (chapterTitle.length < CHAPTER_SUGGESTION_LIMITS.chapterTitleMin) {
    return { ok: false, error: 'Chapter title is missing or too short.' };
  }

  const suggestionText = input.suggestionText.trim();
  if (suggestionText.length < CHAPTER_SUGGESTION_LIMITS.suggestionMin) {
    return {
      ok: false,
      error: `Please enter at least ${CHAPTER_SUGGESTION_LIMITS.suggestionMin} characters so the admin has enough context.`,
    };
  }
  if (suggestionText.length > CHAPTER_SUGGESTION_LIMITS.suggestionMax) {
    return {
      ok: false,
      error: `Suggestion cannot exceed ${CHAPTER_SUGGESTION_LIMITS.suggestionMax} characters.`,
    };
  }

  return {
    ok: true,
    normalized: {
      subjectId: input.subjectId,
      chapterKey,
      chapterTitle,
      suggestionCategory: input.suggestionCategory,
      suggestionText,
    },
  };
}
