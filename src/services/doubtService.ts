import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  sanitizeDisplayName,
  validateDoubtInput,
  validateReplyInput,
  type DoubtDraftInput,
  type DoubtRecord,
  type DoubtReplyRecord,
} from '../utils/doubtValidation';

function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function subscribeDoubts(
  onData: (doubts: DoubtRecord[]) => void,
  onError: (message: string) => void,
): Unsubscribe {
  const path = 'doubts';
  const q = query(
    collection(db, path),
    where('visibility', '==', 'public'),
    limit(100),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const records: DoubtRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          subjectId: d.subjectId || 'fr',
          chapterTitle: String(d.chapterTitle || 'General'),
          standardTag: String(d.standardTag || ''),
          title: String(d.title || ''),
          body: String(d.body || ''),
          authorId: String(d.authorId || ''),
          authorName: String(d.authorName || 'CA Final Student'),
          status: d.status === 'resolved' ? 'resolved' : 'open',
          replyCount: typeof d.replyCount === 'number' ? d.replyCount : 0,
          lastReplyId: String(d.lastReplyId || ''),
          visibility: 'public',
          createdAtMs: timestampToMs(d.createdAt),
          updatedAtMs: timestampToMs(d.updatedAt),
        };
      });
      onData(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(
          wrapped instanceof Error
            ? 'Unable to load doubts right now. Please check your connection or permissions.'
            : 'Unable to load doubts.',
        );
      }
    },
  );
}

export function subscribeReplies(
  doubtId: string,
  onData: (replies: DoubtReplyRecord[]) => void,
  onError: (message: string) => void,
): Unsubscribe {
  const path = `doubts/${doubtId}/replies`;
  const q = query(
    collection(db, 'doubts', doubtId, 'replies'),
    where('visibility', '==', 'public'),
    limit(100),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const records: DoubtReplyRecord[] = snapshot.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            doubtId: String(d.doubtId || doubtId),
            body: String(d.body || ''),
            authorId: String(d.authorId || ''),
            authorName: String(d.authorName || 'CA Final Student'),
            isVerifiedAnswer: Boolean(d.isVerifiedAnswer),
            visibility: 'public' as const,
            createdAtMs: timestampToMs(d.createdAt),
            updatedAtMs: timestampToMs(d.updatedAt),
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        onError('Unable to load replies for this doubt.');
      }
    },
  );
}

export async function createDoubt(input: DoubtDraftInput, user: User): Promise<string> {
  const check = validateDoubtInput(input);
  if (!check.valid) {
    const firstErr = Object.values(check.errors)[0] || 'Invalid doubt input.';
    throw new Error(firstErr);
  }

  const ref = doc(collection(db, 'doubts'));
  const path = `doubts/${ref.id}`;
  const authorName = sanitizeDisplayName(user.displayName, user.email);

  try {
    await setDoc(ref, {
      subjectId: check.sanitized.subjectId,
      chapterTitle: check.sanitized.chapterTitle,
      standardTag: check.sanitized.standardTag,
      title: check.sanitized.title,
      body: check.sanitized.body,
      authorId: user.uid,
      authorName,
      status: 'open',
      replyCount: 0,
      lastReplyId: '',
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addReplyToDoubt(
  doubt: DoubtRecord,
  rawBody: string,
  user: User,
): Promise<string> {
  const check = validateReplyInput(rawBody);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid reply.');
  }

  const replyRef = doc(collection(db, 'doubts', doubt.id, 'replies'));
  const doubtRef = doc(db, 'doubts', doubt.id);
  const path = `doubts/${doubt.id}/replies/${replyRef.id}`;
  const authorName = sanitizeDisplayName(user.displayName, user.email);

  try {
    const batch = writeBatch(db);
    batch.set(replyRef, {
      doubtId: doubt.id,
      body: check.sanitized,
      authorId: user.uid,
      authorName,
      isVerifiedAnswer: false,
      visibility: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doubtRef, {
      replyCount: doubt.replyCount + 1,
      lastReplyId: replyRef.id,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return replyRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markDoubtResolved(doubtId: string): Promise<void> {
  const path = `doubts/${doubtId}`;
  try {
    await updateDoc(doc(db, 'doubts', doubtId), {
      status: 'resolved',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reopenDoubtAsAdmin(doubtId: string): Promise<void> {
  const path = `doubts/${doubtId}`;
  try {
    await updateDoc(doc(db, 'doubts', doubtId), {
      status: 'open',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleVerifiedAnswerAsAdmin(
  doubtId: string,
  replyId: string,
  isVerifiedAnswer: boolean,
): Promise<void> {
  const path = `doubts/${doubtId}/replies/${replyId}`;
  try {
    await updateDoc(doc(db, 'doubts', doubtId, 'replies', replyId), {
      isVerifiedAnswer,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDoubt(doubtId: string): Promise<void> {
  const path = `doubts/${doubtId}`;
  try {
    await deleteDoc(doc(db, 'doubts', doubtId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteReply(doubtId: string, replyId: string): Promise<void> {
  const path = `doubts/${doubtId}/replies/${replyId}`;
  try {
    await deleteDoc(doc(db, 'doubts', doubtId, 'replies', replyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
