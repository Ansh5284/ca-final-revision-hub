import type {
  McqQuestion,
  McqQuiz,
  QuizAttemptRecord,
  SubjectId,
} from '../types/archive';
import { reconstructQuizFromQuestionIds, sanitizeQuizId } from './quizEngine';

export type QuizQuestionProgressStatus = 'unanswered' | 'saved_draft' | 'submitted';

export interface QuizStatusFilterSet {
  unanswered: boolean;
  saved_draft: boolean;
  submitted: boolean;
}

export interface QuizQuestionStatusInfo {
  status: QuizQuestionProgressStatus;
  latestSubmittedAttemptId?: string;
  latestSubmittedDate?: string;
  latestDraftAttemptId?: string;
  latestDraftTitle?: string;
}

export const DEFAULT_QUIZ_STATUS_FILTERS: QuizStatusFilterSet = {
  unanswered: true,
  saved_draft: true,
  submitted: false,
};

/**
 * Normalizes any MCQ question ID (from a weekly date quiz like "Q1" OR from a
 * chapter/random quiz like "20261221_Q1") to the exact same canonical scoped ID
 * so attempt status carries seamlessly across Date, Chapter, and Random quizzes.
 */
export function canonicalizeQuizQuestionId(
  rawQuestionId: string,
  quizDate?: string,
): string {
  const cleaned = sanitizeQuizId(rawQuestionId);
  if (/^\d{8}_/.test(cleaned)) {
    return cleaned;
  }
  if (quizDate && /^\d{4}-\d{2}-\d{2}$/.test(quizDate.trim())) {
    const dateTag = quizDate.trim().replace(/-/g, '');
    return sanitizeQuizId(`${dateTag}_${cleaned}`);
  }
  return cleaned;
}

/**
 * Classifies every question across a user's saved Pop Quiz attempts into 3 states:
 * - 'submitted': answered in at least one completed/submitted quiz attempt
 * - 'saved_draft': has a saved answer in an in-progress draft (from any date/chapter/random quiz)
 *                  with no submitted attempt yet
 * - 'unanswered': absent from the map (no saved answer in any draft or submission)
 */
export function buildQuizQuestionStatusMap(
  attempts: QuizAttemptRecord[],
  subjectId?: SubjectId,
): Record<string, QuizQuestionStatusInfo> {
  const filtered = subjectId
    ? attempts.filter((a) => a.subjectId === subjectId)
    : attempts;

  // Newest first so latest attempt metadata wins cleanly
  const sorted = [...filtered].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  const map: Record<string, QuizQuestionStatusInfo> = {};

  for (const att of sorted) {
    const answeredKeys = Object.keys(att.answers || {});
    for (const rawKey of answeredKeys) {
      const canonicalId = canonicalizeQuizQuestionId(
        rawKey,
        att.mode === 'date' ? att.quizDate : undefined,
      );
      const existing = map[canonicalId];

      if (att.status === 'completed') {
        if (!existing || existing.status !== 'submitted') {
          map[canonicalId] = {
            ...(existing || {}),
            status: 'submitted',
            latestSubmittedAttemptId: att.id,
            latestSubmittedDate: att.quizDate,
          };
        }
      } else {
        // in_progress draft with a saved answer
        if (!existing) {
          map[canonicalId] = {
            status: 'saved_draft',
            latestDraftAttemptId: att.id,
            latestDraftTitle: att.quizTitle,
          };
        } else if (!existing.latestDraftAttemptId) {
          existing.latestDraftAttemptId = att.id;
          existing.latestDraftTitle = att.quizTitle;
        }
      }
    }
  }

  return map;
}

export function getQuizQuestionStatusInfo(
  question: Pick<McqQuestion, 'id' | 'sourceQuizDate'>,
  statusMap: Record<string, QuizQuestionStatusInfo>,
): QuizQuestionStatusInfo {
  const canonicalId = canonicalizeQuizQuestionId(question.id, question.sourceQuizDate);
  return statusMap[canonicalId] || statusMap[sanitizeQuizId(question.id)] || { status: 'unanswered' };
}

export function countQuizQuestionsByStatus(
  questions: Array<Pick<McqQuestion, 'id' | 'sourceQuizDate'>>,
  statusMap: Record<string, QuizQuestionStatusInfo>,
): {
  total: number;
  unanswered: number;
  saved_draft: number;
  submitted: number;
} {
  let unanswered = 0;
  let saved_draft = 0;
  let submitted = 0;

  for (const q of questions) {
    const info = getQuizQuestionStatusInfo(q, statusMap);
    if (info.status === 'submitted') submitted += 1;
    else if (info.status === 'saved_draft') saved_draft += 1;
    else unanswered += 1;
  }

  return {
    total: questions.length,
    unanswered,
    saved_draft,
    submitted,
  };
}

export function filterQuizQuestionsByStatus<
  T extends Pick<McqQuestion, 'id' | 'sourceQuizDate'>,
>(
  questions: T[],
  statusMap: Record<string, QuizQuestionStatusInfo>,
  filters: QuizStatusFilterSet,
): T[] {
  return questions.filter((q) => {
    const info = getQuizQuestionStatusInfo(q, statusMap);
    return Boolean(filters[info.status]);
  });
}

/**
 * Resolves the full McqQuiz object for ANY saved attempt (weekly date quiz, chapter mix,
 * or random mix) so both "Resume" and "View Results" always work reliably.
 */
export function resolveQuizForSavedAttempt(
  allQuizzes: McqQuiz[],
  attempt: QuizAttemptRecord,
  subjectName: string,
): McqQuiz | null {
  const subjectPool = allQuizzes.filter((q) => q.subjectId === attempt.subjectId);

  // 1. Direct quizId match (weekly date quizzes loaded from Drive)
  const exact =
    subjectPool.find((q) => q.quizId === attempt.quizId) ||
    allQuizzes.find((q) => q.quizId === attempt.quizId) ||
    null;
  if (exact) return exact;

  // 2. Weekly date quiz fallback by publishedDate
  if (attempt.mode === 'date') {
    const byDate = subjectPool.find((q) => q.publishedDate === attempt.quizDate);
    if (byDate) return byDate;
  }

  // 3. Custom chapter / random quizzes (or date quiz whose Drive file ID changed):
  //    reconstruct directly from saved questionIds (or saved answer keys as last resort)
  const targetQuestionIds =
    attempt.questionIds && attempt.questionIds.length > 0
      ? attempt.questionIds
      : Object.keys(attempt.answers || {});

  if (targetQuestionIds.length === 0) return null;

  return reconstructQuizFromQuestionIds(subjectPool, {
    quizId: attempt.quizId,
    quizTitle: attempt.quizTitle,
    subjectId: attempt.subjectId,
    subjectName,
    quizDate: attempt.quizDate,
    mode: attempt.mode,
    filterLabel: attempt.filterLabel,
    questionIds: targetQuestionIds,
  });
}
