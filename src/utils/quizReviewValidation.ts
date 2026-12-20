import type {
  McqQuestion,
  QuestionIssueCategory,
  QuestionRemarkSourceMode,
  QuestionRemarkType,
  QuizQuestionReportRecord,
  SubjectId,
} from '../types/archive';

const VALID_SUBJECT_IDS: SubjectId[] = ['fr', 'afm', 'audit', 'dt', 'idt'];
const VALID_ISSUE_CATEGORIES: QuestionIssueCategory[] = [
  'wrong_answer',
  'ambiguous_question',
  'outdated_law',
  'calculation_error',
  'other',
];
const VALID_REMARK_TYPES: QuestionRemarkType[] = [
  'answer_correction',
  'exception',
  'clarification',
  'errata',
];
const VALID_SOURCE_MODES: QuestionRemarkSourceMode[] = [
  'user_verified',
  'admin_modified',
  'admin_custom',
];

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Verbatim synchronized with firebase-blueprint.json & firestore.rules.
 */
export const QUESTION_REVIEW_LIMITS = {
  questionKeyMin: 3,
  questionKeyMax: 128,
  questionNoMin: 1,
  questionNoMax: 32,
  questionSnippetMin: 1,
  questionSnippetMax: 240,
  standardRefMax: 80,
  concernTextMin: 10,
  concernTextMax: 1500,
  reporterNameMin: 1,
  reporterNameMax: 80,
  adminResolutionNoteMax: 500,
  remarkTextMin: 5,
  remarkTextMax: 2000,
  creditedUserNameMax: 80,
  sourceReportIdMax: 128,
} as const;

export const QUESTION_ISSUE_CATEGORY_LABELS: Record<QuestionIssueCategory, string> = {
  wrong_answer: 'Answer key / option seems incorrect',
  calculation_error: 'Calculation / figure mismatch',
  outdated_law: 'Outdated provision / ICAI amendment',
  ambiguous_question: 'Ambiguous wording or missing data',
  other: 'Other exception / note',
};

export const QUESTION_REMARK_TYPE_LABELS: Record<QuestionRemarkType, string> = {
  answer_correction: 'Answer Key Correction',
  exception: 'ICAI Exception / Caveat',
  clarification: 'Admin Clarification',
  errata: 'Question Errata',
};

function sanitizeIdSegment(raw: string, maxLen: number): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

/**
 * Builds a deterministic, cross-quiz canonical question key so a verified remark
 * attaches cleanly to the same question whether viewed in a Date-wise quiz,
 * Chapter/Standard quiz, or Cross-Date Random quiz.
 *
 * Format: `<subjectId>__<YYYY-MM-DD>__<questionNoOrId>`
 */
export function buildCanonicalQuestionKey(params: {
  subjectId: SubjectId;
  quizDate: string;
  questionNo?: string;
  questionId?: string;
}): string {
  const subj = VALID_SUBJECT_IDS.includes(params.subjectId) ? params.subjectId : 'fr';
  const datePart = ISO_DATE_PATTERN.test(params.quizDate.trim())
    ? params.quizDate.trim()
    : '1970-01-01';

  let rawIdentifier = (params.questionNo || '').trim();
  if (!rawIdentifier && params.questionId) {
    // Strip composite date prefix added by buildChapterQuiz / buildRandomQuiz (`2026-12-10__Q5` -> `Q5`)
    rawIdentifier = params.questionId.trim().replace(/^\d{4}-\d{2}-\d{2}__/, '');
  }

  const cleanQ = sanitizeIdSegment(rawIdentifier || 'Q1', 64) || 'Q1';
  const key = `${subj}__${datePart}__${cleanQ}`.slice(0, QUESTION_REVIEW_LIMITS.questionKeyMax);
  return ID_PATTERN.test(key) ? key : `${subj}__${datePart}__Q1`;
}

export function buildQuestionKeyForMcq(
  question: McqQuestion,
  fallbackSubjectId: SubjectId,
  fallbackQuizDate: string,
): string {
  return buildCanonicalQuestionKey({
    subjectId: fallbackSubjectId,
    quizDate: question.sourceQuizDate || fallbackQuizDate,
    questionNo: question.questionNo,
    questionId: question.id,
  });
}

export function buildQuestionSnippet(questionText: string): string {
  const normalized = questionText.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'Quiz question';
  if (normalized.length <= QUESTION_REVIEW_LIMITS.questionSnippetMax) return normalized;
  return `${normalized.slice(0, QUESTION_REVIEW_LIMITS.questionSnippetMax - 1).trimEnd()}…`;
}

export interface QuestionReportDraftInput {
  questionKey: string;
  subjectId: SubjectId;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  standardRef: string;
  issueCategory: QuestionIssueCategory;
  concernText: string;
  reporterName: string;
}

export interface ValidatedQuestionReportPayload {
  questionKey: string;
  subjectId: SubjectId;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  standardRef: string;
  issueCategory: QuestionIssueCategory;
  concernText: string;
  reporterName: string;
}

export function validateQuestionReportInput(input: QuestionReportDraftInput): {
  valid: boolean;
  error?: string;
  sanitized?: ValidatedQuestionReportPayload;
} {
  const questionKey = input.questionKey.trim();
  if (
    questionKey.length < QUESTION_REVIEW_LIMITS.questionKeyMin ||
    questionKey.length > QUESTION_REVIEW_LIMITS.questionKeyMax ||
    !ID_PATTERN.test(questionKey)
  ) {
    return { valid: false, error: 'Invalid question reference.' };
  }

  if (!VALID_SUBJECT_IDS.includes(input.subjectId)) {
    return { valid: false, error: 'Invalid subject identifier.' };
  }

  const quizDate = input.quizDate.trim();
  if (!ISO_DATE_PATTERN.test(quizDate)) {
    return { valid: false, error: 'Invalid quiz date format.' };
  }

  if (!VALID_ISSUE_CATEGORIES.includes(input.issueCategory)) {
    return { valid: false, error: 'Please pick a valid concern category.' };
  }

  const concernText = input.concernText.trim();
  if (concernText.length < QUESTION_REVIEW_LIMITS.concernTextMin) {
    return {
      valid: false,
      error: `Please explain your concern in at least ${QUESTION_REVIEW_LIMITS.concernTextMin} characters so it can be verified properly.`,
    };
  }
  if (concernText.length > QUESTION_REVIEW_LIMITS.concernTextMax) {
    return {
      valid: false,
      error: `Concern note must be at most ${QUESTION_REVIEW_LIMITS.concernTextMax} characters.`,
    };
  }

  const questionNo =
    input.questionNo.trim().slice(0, QUESTION_REVIEW_LIMITS.questionNoMax) || 'Q1';
  const questionSnippet = buildQuestionSnippet(input.questionSnippet);
  const standardRef = input.standardRef.trim().slice(0, QUESTION_REVIEW_LIMITS.standardRefMax);
  const reporterName =
    input.reporterName.trim().slice(0, QUESTION_REVIEW_LIMITS.reporterNameMax) ||
    'CA Final Student';

  return {
    valid: true,
    sanitized: {
      questionKey,
      subjectId: input.subjectId,
      quizDate,
      questionNo,
      questionSnippet,
      standardRef,
      issueCategory: input.issueCategory,
      concernText,
      reporterName,
    },
  };
}

export interface QuestionRemarkDraftInput {
  questionKey: string;
  subjectId: SubjectId;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  remarkType: QuestionRemarkType;
  remarkText: string;
  sourceMode: QuestionRemarkSourceMode;
  creditedUserName: string;
  sourceReportId?: string;
  isActive: boolean;
}

export interface ValidatedQuestionRemarkPayload {
  questionKey: string;
  subjectId: SubjectId;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  remarkType: QuestionRemarkType;
  remarkText: string;
  sourceMode: QuestionRemarkSourceMode;
  creditedUserName: string;
  sourceReportId: string;
  isActive: boolean;
}

export function validateQuestionRemarkInput(input: QuestionRemarkDraftInput): {
  valid: boolean;
  error?: string;
  sanitized?: ValidatedQuestionRemarkPayload;
} {
  const questionKey = input.questionKey.trim();
  if (
    questionKey.length < QUESTION_REVIEW_LIMITS.questionKeyMin ||
    questionKey.length > QUESTION_REVIEW_LIMITS.questionKeyMax ||
    !ID_PATTERN.test(questionKey)
  ) {
    return { valid: false, error: 'Invalid question key.' };
  }

  if (!VALID_SUBJECT_IDS.includes(input.subjectId)) {
    return { valid: false, error: 'Invalid subject.' };
  }

  const quizDate = input.quizDate.trim();
  if (!ISO_DATE_PATTERN.test(quizDate)) {
    return { valid: false, error: 'Invalid quiz date.' };
  }

  if (!VALID_REMARK_TYPES.includes(input.remarkType)) {
    return { valid: false, error: 'Please pick a valid remark type.' };
  }

  if (!VALID_SOURCE_MODES.includes(input.sourceMode)) {
    return { valid: false, error: 'Invalid remark source mode.' };
  }

  const remarkText = input.remarkText.trim();
  if (remarkText.length < QUESTION_REVIEW_LIMITS.remarkTextMin) {
    return {
      valid: false,
      error: `Published remark must be at least ${QUESTION_REVIEW_LIMITS.remarkTextMin} characters.`,
    };
  }
  if (remarkText.length > QUESTION_REVIEW_LIMITS.remarkTextMax) {
    return {
      valid: false,
      error: `Published remark must be at most ${QUESTION_REVIEW_LIMITS.remarkTextMax} characters.`,
    };
  }

  const questionNo =
    input.questionNo.trim().slice(0, QUESTION_REVIEW_LIMITS.questionNoMax) || 'Q1';
  const questionSnippet = buildQuestionSnippet(input.questionSnippet);
  const creditedUserName =
    input.sourceMode === 'admin_custom'
      ? ''
      : input.creditedUserName.trim().slice(0, QUESTION_REVIEW_LIMITS.creditedUserNameMax);
  const sourceReportId = (input.sourceReportId || '')
    .trim()
    .slice(0, QUESTION_REVIEW_LIMITS.sourceReportIdMax);

  return {
    valid: true,
    sanitized: {
      questionKey,
      subjectId: input.subjectId,
      quizDate,
      questionNo,
      questionSnippet,
      remarkType: input.remarkType,
      remarkText,
      sourceMode: input.sourceMode,
      creditedUserName,
      sourceReportId,
      isActive: Boolean(input.isActive),
    },
  };
}

export function sanitizeAdminResolutionNote(note: string): string {
  return note.trim().slice(0, QUESTION_REVIEW_LIMITS.adminResolutionNoteMax);
}

/**
 * Sorts reports for the admin moderation queue: pending first, then newest first.
 */
export function sortQuestionReportsForAdmin(
  reports: QuizQuestionReportRecord[],
): QuizQuestionReportRecord[] {
  const rank: Record<QuizQuestionReportRecord['status'], number> = {
    pending: 0,
    accepted: 1,
    dismissed: 2,
  };
  return [...reports].sort((a, b) => {
    const statusDiff = rank[a.status] - rank[b.status];
    if (statusDiff !== 0) return statusDiff;
    return b.createdAtMs - a.createdAtMs;
  });
}
