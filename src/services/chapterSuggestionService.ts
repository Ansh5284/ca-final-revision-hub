import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ChapterSuggestionCategory,
  ChapterSuggestionRecord,
  ChapterSuggestionStatus,
  SubjectId,
} from '../types/archive';
import {
  sanitizeAuthorName,
  validateChapterSuggestionInput,
  type ChapterSuggestionDraft,
} from '../utils/chapterSuggestionValidation';

const COLLECTION_NAME = 'chapterSuggestions';

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return Date.now();
}

function mapSuggestionDoc(id: string, data: Record<string, unknown>): ChapterSuggestionRecord {
  return {
    id,
    subjectId: (data.subjectId as SubjectId) || 'fr',
    chapterKey: String(data.chapterKey || ''),
    chapterTitle: String(data.chapterTitle || ''),
    suggestionCategory: (data.suggestionCategory as ChapterSuggestionCategory) || 'other',
    suggestionText: String(data.suggestionText || ''),
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || 'CA Final Student'),
    status: (data.status as ChapterSuggestionStatus) || 'new',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

/**
 * Write-only chapter suggestion submission for signed-in students.
 * Never performs any Firestore read so students cannot view or review suggestions after posting.
 */
export async function submitChapterSuggestion(
  user: User,
  draft: ChapterSuggestionDraft,
): Promise<string> {
  const validated = validateChapterSuggestionInput(draft);
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const authorName = sanitizeAuthorName(user.displayName || user.email?.split('@')[0]);

  try {
    const docRef = await addDoc(collection(db, COLLECTION_NAME), {
      subjectId: validated.normalized.subjectId,
      chapterKey: validated.normalized.chapterKey,
      chapterTitle: validated.normalized.chapterTitle,
      suggestionCategory: validated.normalized.suggestionCategory,
      suggestionText: validated.normalized.suggestionText,
      authorId: user.uid,
      authorName,
      status: 'new',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, COLLECTION_NAME);
  }
}

/**
 * On-demand admin-only fetch for chapter suggestions.
 * Must ONLY be called when the verified admin explicitly requests to load or refresh suggestions.
 */
export async function fetchChapterSuggestionsForAdmin(options?: {
  subjectFilter?: SubjectId | 'all';
  maxResults?: number;
}): Promise<ChapterSuggestionRecord[]> {
  const maxResults = options?.maxResults ?? 100;
  const subjectFilter = options?.subjectFilter ?? 'all';

  try {
    const colRef = collection(db, COLLECTION_NAME);
    const q =
      subjectFilter !== 'all'
        ? query(
            colRef,
            where('subjectId', '==', subjectFilter),
            orderBy('createdAt', 'desc'),
            limit(maxResults),
          )
        : query(colRef, orderBy('createdAt', 'desc'), limit(maxResults));

    const snap = await getDocs(q);
    return snap.docs.map((d) => mapSuggestionDoc(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COLLECTION_NAME);
  }
}

export async function updateChapterSuggestionStatus(
  suggestionId: string,
  status: ChapterSuggestionStatus,
): Promise<void> {
  try {
    await updateDoc(doc(db, COLLECTION_NAME, suggestionId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${COLLECTION_NAME}/${suggestionId}`);
  }
}

export async function deleteChapterSuggestion(suggestionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, suggestionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${COLLECTION_NAME}/${suggestionId}`);
  }
}
