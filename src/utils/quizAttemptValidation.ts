import type {
  McqQuiz,
  QuizAttemptMode,
  QuizAttemptStatus,
  SubjectId,
} from '../types/archive';

/**
 * Verbatim validation constants synchronized with firebase-blueprint.json & firestore.rules.
 */
export const QUIZ_ATTEMPT_LIMITS = {
  idMax: 128,
  titleMin: 2,
  titleMax: 200,
  filterLabelMax: 160,
  maxQuestions: 150,
  maxMarks: 1000,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  datePattern: /^\d{4}-\d{2}-\d{2}$/,
} as const;

export const VALID_QUIZ_SUBJECTS: readonly SubjectId[] = [
  'fr',
  'afm',
  'audit',
  'dt',
  'idt',
] as const;

export interface SanitizedQuizAttemptPayload {
  userId: string;
  quizId: string;
  quizTitle: string;
  subjectId: SubjectId;
  quizDate: string;
  mode: QuizAttemptMode;
  filterLabel: string;
  status: QuizAttemptStatus;
  answers: Record<string, number>;
  questionIds: string[];
  earnedMarks: number;
  totalMarks: number;
  correctCount: number;
  attemptedCount: number;
  totalQuestions: number;
  percentage: number;
}

export function sanitizeAttemptDocId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, QUIZ_ATTEMPT_LIMITS.idMax);
  return cleaned || `attempt_${Date.now()}`;
}

/**
 * Builds a deterministic draft ID for a signed-in user + quiz so saving progress
 * updates a single compact draft document instead of creating duplicates.
 */
export function buildDraftAttemptId(userId: string, quizId: string): string {
  return sanitizeAttemptDocId(`${userId.slice(0, 28)}_draft_${quizId.slice(0, 80)}`);
}

/**
 * Builds a unique attempt ID when starting a fresh attempt or retake (preserving completed history).
 */
export function buildFreshAttemptId(userId: string, quizId: string, nonce = Date.now()): string {
  return sanitizeAttemptDocId(`${userId.slice(0, 24)}_${quizId.slice(0, 72)}_${nonce}`);
}

/**
 * Sanitizes and validates an outgoing QuizAttempt payload strictly against
 * firebase-blueprint.json and firestore.rules volumetric bounds.
 */
export function prepareQuizAttemptPayload(params: {
  userId: string;
  quiz: McqQuiz;
  answers: Record<string, number>;
  status: QuizAttemptStatus;
  evaluation?: {
    earnedMarks: number;
    totalMarks: number;
    correctCount: number;
    attemptedCount: number;
    totalQuestions: number;
    percentage: number;
  };
}): { valid: boolean; error: string | null; payload: SanitizedQuizAttemptPayload | null } {
  const userId = params.userId.trim();
  const quizId = sanitizeAttemptDocId(params.quiz.quizId);

  if (!QUIZ_ATTEMPT_LIMITS.idPattern.test(userId) || userId.length > QUIZ_ATTEMPT_LIMITS.idMax) {
    return { valid: false, error: 'Invalid authenticated user ID.', payload: null };
  }
  if (!VALID_QUIZ_SUBJECTS.includes(params.quiz.subjectId)) {
    return { valid: false, error: 'Invalid subject identifier.', payload: null };
  }

  const quizDate = QUIZ_ATTEMPT_LIMITS.datePattern.test(params.quiz.publishedDate)
    ? params.quiz.publishedDate
    : new Date().toISOString().slice(0, 10);

  const quizTitle = params.quiz.title
    .trim()
    .slice(0, QUIZ_ATTEMPT_LIMITS.titleMax);
  if (quizTitle.length < QUIZ_ATTEMPT_LIMITS.titleMin) {
    return { valid: false, error: 'Quiz title is too short.', payload: null };
  }

  const questionIds = params.quiz.questions
    .slice(0, QUIZ_ATTEMPT_LIMITS.maxQuestions)
    .map((q) => q.id);

  if (questionIds.length === 0) {
    return { valid: false, error: 'Quiz contains no valid questions.', payload: null };
  }

  const allowedQIds = new Set(questionIds);
  const sanitizedAnswers: Record<string, number> = {};
  for (const [qId, optIdx] of Object.entries(params.answers)) {
    if (!allowedQIds.has(qId)) continue;
    if (typeof optIdx === 'number' && Number.isInteger(optIdx) && optIdx >= 0 && optIdx <= 25) {
      sanitizedAnswers[qId] = optIdx;
    }
  }

  const totalQuestions = questionIds.length;
  const rawTotalMarks = Math.min(
    QUIZ_ATTEMPT_LIMITS.maxMarks,
    Math.max(1, params.evaluation?.totalMarks ?? params.quiz.totalMarks ?? totalQuestions * 2),
  );
  const attemptedCount = Math.min(totalQuestions, Object.keys(sanitizedAnswers).length);

  const isCompleted = params.status === 'completed';
  const earnedMarks = isCompleted
    ? Math.min(rawTotalMarks, Math.max(0, params.evaluation?.earnedMarks ?? 0))
    : 0;
  const correctCount = isCompleted
    ? Math.min(totalQuestions, Math.max(0, Math.round(params.evaluation?.correctCount ?? 0)))
    : 0;
  const percentage = isCompleted
    ? Math.min(100, Math.max(0, Math.round(params.evaluation?.percentage ?? 0)))
    : 0;

  const mode: QuizAttemptMode =
    params.quiz.mode === 'chapter' || params.quiz.mode === 'random' ? params.quiz.mode : 'date';
  const filterLabel = (params.quiz.filterLabel || '')
    .trim()
    .slice(0, QUIZ_ATTEMPT_LIMITS.filterLabelMax);

  return {
    valid: true,
    error: null,
    payload: {
      userId,
      quizId,
      quizTitle,
      subjectId: params.quiz.subjectId,
      quizDate,
      mode,
      filterLabel,
      status: params.status,
      answers: sanitizedAnswers,
      questionIds,
      earnedMarks,
      totalMarks: rawTotalMarks,
      correctCount,
      attemptedCount,
      totalQuestions,
      percentage,
    },
  };
}
