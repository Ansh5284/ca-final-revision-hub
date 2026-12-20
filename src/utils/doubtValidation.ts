import type { SubjectId } from '../types/archive';

/**
 * Verbatim validation constants synchronized with firebase-blueprint.json & firestore.rules.
 */
export const DOUBT_LIMITS = {
  chapterMin: 2,
  chapterMax: 140,
  standardMax: 40,
  titleMin: 8,
  titleMax: 160,
  bodyMin: 15,
  bodyMax: 4000,
  authorNameMin: 1,
  authorNameMax: 80,
  replyMin: 5,
  replyMax: 3000,
} as const;

export const VALID_SUBJECT_IDS: readonly SubjectId[] = ['fr', 'afm', 'audit', 'dt', 'idt'] as const;

export type DoubtStatus = 'open' | 'resolved';

export interface DoubtRecord {
  id: string;
  subjectId: SubjectId;
  chapterTitle: string;
  standardTag: string;
  title: string;
  body: string;
  authorId: string;
  authorName: string;
  status: DoubtStatus;
  replyCount: number;
  lastReplyId: string;
  visibility: 'public';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DoubtReplyRecord {
  id: string;
  doubtId: string;
  body: string;
  authorId: string;
  authorName: string;
  isVerifiedAnswer: boolean;
  visibility: 'public';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DoubtDraftInput {
  subjectId: SubjectId;
  chapterTitle: string;
  standardTag: string;
  title: string;
  body: string;
}

/**
 * Produces a safe public display name with zero PII leakage (never exposes full email addresses).
 */
export function sanitizeDisplayName(rawName?: string | null, email?: string | null): string {
  const cleanedName = (rawName || '').trim().replace(/\s+/g, ' ');
  if (cleanedName && !cleanedName.includes('@')) {
    return cleanedName.slice(0, DOUBT_LIMITS.authorNameMax);
  }
  if (email && email.includes('@')) {
    const localPart = email
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .trim();
    if (localPart) {
      return localPart.slice(0, DOUBT_LIMITS.authorNameMax);
    }
  }
  return 'CA Final Student';
}

export function validateDoubtInput(input: DoubtDraftInput): {
  valid: boolean;
  errors: Partial<Record<keyof DoubtDraftInput, string>>;
  sanitized: DoubtDraftInput;
} {
  const errors: Partial<Record<keyof DoubtDraftInput, string>> = {};
  const chapterTitle = input.chapterTitle.trim().slice(0, DOUBT_LIMITS.chapterMax);
  const standardTag = input.standardTag.trim().slice(0, DOUBT_LIMITS.standardMax);
  const title = input.title.trim();
  const body = input.body.trim();

  if (!VALID_SUBJECT_IDS.includes(input.subjectId)) {
    errors.subjectId = 'Choose a valid CA Final subject.';
  }
  if (chapterTitle.length < DOUBT_LIMITS.chapterMin) {
    errors.chapterTitle = `Chapter or topic must be at least ${DOUBT_LIMITS.chapterMin} characters.`;
  }
  if (title.length < DOUBT_LIMITS.titleMin) {
    errors.title = `Doubt title must be at least ${DOUBT_LIMITS.titleMin} characters.`;
  } else if (title.length > DOUBT_LIMITS.titleMax) {
    errors.title = `Doubt title cannot exceed ${DOUBT_LIMITS.titleMax} characters.`;
  }
  if (body.length < DOUBT_LIMITS.bodyMin) {
    errors.body = `Please add at least ${DOUBT_LIMITS.bodyMin} characters explaining your doubt.`;
  } else if (body.length > DOUBT_LIMITS.bodyMax) {
    errors.body = `Doubt description cannot exceed ${DOUBT_LIMITS.bodyMax} characters.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      subjectId: input.subjectId,
      chapterTitle,
      standardTag,
      title: title.slice(0, DOUBT_LIMITS.titleMax),
      body: body.slice(0, DOUBT_LIMITS.bodyMax),
    },
  };
}

export function validateReplyInput(rawBody: string): {
  valid: boolean;
  error: string | null;
  sanitized: string;
} {
  const body = rawBody.trim();
  if (body.length < DOUBT_LIMITS.replyMin) {
    return {
      valid: false,
      error: `Reply must be at least ${DOUBT_LIMITS.replyMin} characters.`,
      sanitized: body,
    };
  }
  if (body.length > DOUBT_LIMITS.replyMax) {
    return {
      valid: false,
      error: `Reply cannot exceed ${DOUBT_LIMITS.replyMax} characters.`,
      sanitized: body.slice(0, DOUBT_LIMITS.replyMax),
    };
  }
  return {
    valid: true,
    error: null,
    sanitized: body,
  };
}

export function filterAndSortDoubts(
  doubts: DoubtRecord[],
  options: {
    subjectFilter: SubjectId | 'all';
    statusFilter: DoubtStatus | 'all';
    searchQuery: string;
  },
): DoubtRecord[] {
  const q = options.searchQuery.trim().toLowerCase();
  return doubts
    .filter((d) => {
      if (options.subjectFilter !== 'all' && d.subjectId !== options.subjectFilter) return false;
      if (options.statusFilter !== 'all' && d.status !== options.statusFilter) return false;
      if (!q) return true;
      const hay =
        `${d.title} ${d.body} ${d.chapterTitle} ${d.standardTag} ${d.authorName}`.toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}
