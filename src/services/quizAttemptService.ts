import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  McqQuiz,
  QuizAttemptMode,
  QuizAttemptRecord,
  QuizEvaluationResult,
  SubjectId,
} from '../types/archive';
import {
  buildDraftAttemptId,
  buildFreshAttemptId,
  prepareQuizAttemptPayload,
} from '../utils/quizAttemptValidation';

const COLLECTION_NAME = 'quizAttempts';

function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function parseAnswersMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(v);
    if (Number.isInteger(num) && num >= 0) {
      out[k] = num;
    }
  }
  return out;
}

function mapDocToAttempt(id: string, d: Record<string, unknown>): QuizAttemptRecord {
  const mode: QuizAttemptMode =
    d.mode === 'chapter' || d.mode === 'random' ? d.mode : 'date';
  return {
    id,
    userId: String(d.userId || ''),
    quizId: String(d.quizId || ''),
    quizTitle: String(d.quizTitle || 'CA Final Quiz'),
    subjectId: (d.subjectId as SubjectId) || 'fr',
    quizDate: String(d.quizDate || ''),
    mode,
    filterLabel: String(d.filterLabel || ''),
    status: d.status === 'completed' ? 'completed' : 'in_progress',
    answers: parseAnswersMap(d.answers),
    questionIds: Array.isArray(d.questionIds) ? d.questionIds.map(String) : [],
    earnedMarks: Number(d.earnedMarks) || 0,
    totalMarks: Number(d.totalMarks) || 1,
    correctCount: Number(d.correctCount) || 0,
    attemptedCount: Number(d.attemptedCount) || 0,
    totalQuestions: Number(d.totalQuestions) || 1,
    percentage: Number(d.percentage) || 0,
    createdAtMs: timestampToMs(d.createdAt),
    updatedAtMs: timestampToMs(d.updatedAt),
  };
}

/**
 * Loads the signed-in user's saved quiz attempts using a single bounded getDocs query
 * (no composite index required, minimal free-tier read cost).
 */
export async function fetchUserQuizAttempts(user: User): Promise<QuizAttemptRecord[]> {
  const path = COLLECTION_NAME;
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', user.uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => mapDocToAttempt(docSnap.id, docSnap.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Saves an in-progress quiz draft to Firestore (updates existing draft if present, else creates one).
 */
export async function saveQuizProgressDraft(params: {
  user: User;
  quiz: McqQuiz;
  answers: Record<string, number>;
  existingDraftId?: string | null;
}): Promise<QuizAttemptRecord> {
  const prep = prepareQuizAttemptPayload({
    userId: params.user.uid,
    quiz: params.quiz,
    answers: params.answers,
    status: 'in_progress',
  });
  if (!prep.valid || !prep.payload) {
    throw new Error(prep.error || 'Could not validate quiz draft.');
  }

  const docId =
    params.existingDraftId || buildDraftAttemptId(params.user.uid, params.quiz.quizId);
  const ref = doc(db, COLLECTION_NAME, docId);
  const path = `${COLLECTION_NAME}/${docId}`;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists() && existingSnap.data()?.status === 'in_progress') {
      await updateDoc(ref, {
        answers: prep.payload.answers,
        questionIds: prep.payload.questionIds,
        attemptedCount: prep.payload.attemptedCount,
        updatedAt: serverTimestamp(),
      });
      const now = Date.now();
      return {
        id: docId,
        ...prep.payload,
        createdAtMs: timestampToMs(existingSnap.data()?.createdAt),
        updatedAtMs: now,
      };
    }

    // If deterministic draft ID was already completed previously, use a fresh ID for the new draft
    const targetId = existingSnap.exists()
      ? buildFreshAttemptId(params.user.uid, params.quiz.quizId)
      : docId;
    const targetRef = doc(db, COLLECTION_NAME, targetId);

    await setDoc(targetRef, {
      ...prep.payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      id: targetId,
      ...prep.payload,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Submits a completed quiz attempt to Firestore (terminal transition if updating an in-progress draft,
 * or creates a brand-new completed attempt document if retaking or submitting directly).
 */
export async function submitQuizAttempt(params: {
  user: User;
  quiz: McqQuiz;
  answers: Record<string, number>;
  evaluation: QuizEvaluationResult;
  existingDraftId?: string | null;
}): Promise<QuizAttemptRecord> {
  const prep = prepareQuizAttemptPayload({
    userId: params.user.uid,
    quiz: params.quiz,
    answers: params.answers,
    status: 'completed',
    evaluation: params.evaluation,
  });
  if (!prep.valid || !prep.payload) {
    throw new Error(prep.error || 'Could not validate quiz submission.');
  }

  const now = Date.now();

  // If the student had an active in_progress draft, transition that draft cleanly -> completed
  if (params.existingDraftId) {
    const draftRef = doc(db, COLLECTION_NAME, params.existingDraftId);
    const draftPath = `${COLLECTION_NAME}/${params.existingDraftId}`;
    try {
      const snap = await getDoc(draftRef);
      if (snap.exists() && snap.data()?.status === 'in_progress') {
        await updateDoc(draftRef, {
          answers: prep.payload.answers,
          questionIds: prep.payload.questionIds,
          status: 'completed',
          earnedMarks: prep.payload.earnedMarks,
          totalMarks: prep.payload.totalMarks,
          correctCount: prep.payload.correctCount,
          attemptedCount: prep.payload.attemptedCount,
          totalQuestions: prep.payload.totalQuestions,
          percentage: prep.payload.percentage,
          updatedAt: serverTimestamp(),
        });
        return {
          id: params.existingDraftId,
          ...prep.payload,
          createdAtMs: timestampToMs(snap.data()?.createdAt),
          updatedAtMs: now,
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, draftPath);
    }
  }

  // Otherwise create a fresh immutable completed attempt document (preserves past attempts!)
  const freshId = buildFreshAttemptId(params.user.uid, params.quiz.quizId);
  const freshRef = doc(db, COLLECTION_NAME, freshId);
  const freshPath = `${COLLECTION_NAME}/${freshId}`;

  try {
    await setDoc(freshRef, {
      ...prep.payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: freshId,
      ...prep.payload,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, freshPath);
  }
}

export async function deleteQuizAttempt(attemptId: string): Promise<void> {
  const path = `${COLLECTION_NAME}/${attemptId}`;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, attemptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
