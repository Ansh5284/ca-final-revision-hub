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
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  QuestionIssueCategory,
  QuestionRemarkSourceMode,
  QuestionRemarkType,
  QuizQuestionRemarkRecord,
  QuizQuestionReportRecord,
  SubjectId,
} from '../types/archive';
import { sanitizeDisplayName } from '../utils/doubtValidation';
import {
  sanitizeAdminResolutionNote,
  sortQuestionReportsForAdmin,
  validateQuestionRemarkInput,
  validateQuestionReportInput,
} from '../utils/quizReviewValidation';

const REPORTS_COLLECTION = 'quizQuestionReports';
const REMARKS_COLLECTION = 'quizQuestionRemarks';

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

function mapDocToReport(id: string, d: Record<string, unknown>): QuizQuestionReportRecord {
  const status =
    d.status === 'accepted' || d.status === 'dismissed' ? d.status : 'pending';
  const issueCategory =
    d.issueCategory === 'wrong_answer' ||
    d.issueCategory === 'ambiguous_question' ||
    d.issueCategory === 'outdated_law' ||
    d.issueCategory === 'calculation_error'
      ? d.issueCategory
      : 'other';

  return {
    id,
    questionKey: String(d.questionKey || ''),
    subjectId: (d.subjectId as SubjectId) || 'fr',
    quizDate: String(d.quizDate || ''),
    questionNo: String(d.questionNo || 'Q1'),
    questionSnippet: String(d.questionSnippet || ''),
    standardRef: String(d.standardRef || ''),
    issueCategory,
    concernText: String(d.concernText || ''),
    reporterId: String(d.reporterId || ''),
    reporterName: String(d.reporterName || 'CA Final Student'),
    status,
    adminResolutionNote: String(d.adminResolutionNote || ''),
    createdAtMs: timestampToMs(d.createdAt),
    updatedAtMs: timestampToMs(d.updatedAt),
  };
}

function mapDocToRemark(id: string, d: Record<string, unknown>): QuizQuestionRemarkRecord {
  const remarkType =
    d.remarkType === 'answer_correction' ||
    d.remarkType === 'exception' ||
    d.remarkType === 'errata'
      ? d.remarkType
      : 'clarification';
  const sourceMode =
    d.sourceMode === 'user_verified' || d.sourceMode === 'admin_modified'
      ? d.sourceMode
      : 'admin_custom';

  return {
    questionKey: String(d.questionKey || id),
    subjectId: (d.subjectId as SubjectId) || 'fr',
    quizDate: String(d.quizDate || ''),
    questionNo: String(d.questionNo || 'Q1'),
    questionSnippet: String(d.questionSnippet || ''),
    remarkType,
    remarkText: String(d.remarkText || ''),
    sourceMode,
    creditedUserName: String(d.creditedUserName || ''),
    sourceReportId: String(d.sourceReportId || ''),
    isActive: d.isActive !== false,
    visibility: 'public',
    updatedByAdminId: String(d.updatedByAdminId || ''),
    createdAtMs: timestampToMs(d.createdAt),
    updatedAtMs: timestampToMs(d.updatedAt),
  };
}

/**
 * Loads all published admin-verified question remarks in a single bounded query
 * (zero composite indexes required, free-tier friendly).
 */
export async function fetchPublishedQuestionRemarks(): Promise<
  Record<string, QuizQuestionRemarkRecord>
> {
  const path = REMARKS_COLLECTION;
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      limit(200),
    );
    const snap = await getDocs(q);
    const map: Record<string, QuizQuestionRemarkRecord> = {};
    for (const docSnap of snap.docs) {
      const record = mapDocToRemark(docSnap.id, docSnap.data() as Record<string, unknown>);
      map[record.questionKey] = record;
    }
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Loads the signed-in student's own submitted question concerns (bounded single-where query).
 */
export async function fetchUserQuestionReports(
  user: User,
): Promise<QuizQuestionReportRecord[]> {
  const path = REPORTS_COLLECTION;
  try {
    const q = query(
      collection(db, path),
      where('reporterId', '==', user.uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => mapDocToReport(docSnap.id, docSnap.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Admin-only: loads all student-reported question concerns across subjects for verification.
 */
export async function fetchAllQuestionReportsForAdmin(): Promise<QuizQuestionReportRecord[]> {
  const path = REPORTS_COLLECTION;
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    const list = snap.docs.map((docSnap) =>
      mapDocToReport(docSnap.id, docSnap.data() as Record<string, unknown>),
    );
    return sortQuestionReportsForAdmin(list);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Signed-in student submits a concern/review on a specific quiz question for admin verification.
 */
export async function submitQuestionReport(params: {
  user: User;
  questionKey: string;
  subjectId: SubjectId;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  standardRef: string;
  issueCategory: QuestionIssueCategory;
  concernText: string;
}): Promise<QuizQuestionReportRecord> {
  const reporterName = sanitizeDisplayName(params.user.displayName, params.user.email);
  const check = validateQuestionReportInput({
    questionKey: params.questionKey,
    subjectId: params.subjectId,
    quizDate: params.quizDate,
    questionNo: params.questionNo,
    questionSnippet: params.questionSnippet,
    standardRef: params.standardRef,
    issueCategory: params.issueCategory,
    concernText: params.concernText,
    reporterName,
  });

  if (!check.valid || !check.sanitized) {
    throw new Error(check.error || 'Please check your question concern details.');
  }

  const ref = doc(collection(db, REPORTS_COLLECTION));
  const path = `${REPORTS_COLLECTION}/${ref.id}`;
  const now = Date.now();

  try {
    await setDoc(ref, {
      ...check.sanitized,
      reporterId: params.user.uid,
      status: 'pending',
      adminResolutionNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id: ref.id,
      ...check.sanitized,
      reporterId: params.user.uid,
      status: 'pending',
      adminResolutionNote: '',
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function withdrawQuestionReport(reportId: string): Promise<void> {
  const path = `${REPORTS_COLLECTION}/${reportId}`;
  try {
    await deleteDoc(doc(db, REPORTS_COLLECTION, reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Admin-only: directly creates or updates an official question remark (without requiring a user report).
 */
export async function upsertQuestionRemarkAsAdmin(params: {
  adminUser: User;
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
}): Promise<QuizQuestionRemarkRecord> {
  const check = validateQuestionRemarkInput({
    questionKey: params.questionKey,
    subjectId: params.subjectId,
    quizDate: params.quizDate,
    questionNo: params.questionNo,
    questionSnippet: params.questionSnippet,
    remarkType: params.remarkType,
    remarkText: params.remarkText,
    sourceMode: params.sourceMode,
    creditedUserName: params.creditedUserName,
    sourceReportId: params.sourceReportId,
    isActive: params.isActive,
  });

  if (!check.valid || !check.sanitized) {
    throw new Error(check.error || 'Invalid official remark.');
  }

  const ref = doc(db, REMARKS_COLLECTION, check.sanitized.questionKey);
  const path = `${REMARKS_COLLECTION}/${check.sanitized.questionKey}`;
  const now = Date.now();

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        questionNo: check.sanitized.questionNo,
        questionSnippet: check.sanitized.questionSnippet,
        remarkType: check.sanitized.remarkType,
        remarkText: check.sanitized.remarkText,
        sourceMode: check.sanitized.sourceMode,
        creditedUserName: check.sanitized.creditedUserName,
        sourceReportId: check.sanitized.sourceReportId,
        isActive: check.sanitized.isActive,
        updatedByAdminId: params.adminUser.uid,
        updatedAt: serverTimestamp(),
      });
      return {
        ...check.sanitized,
        visibility: 'public',
        updatedByAdminId: params.adminUser.uid,
        createdAtMs: timestampToMs(existingSnap.data()?.createdAt),
        updatedAtMs: now,
      };
    }

    await setDoc(ref, {
      ...check.sanitized,
      visibility: 'public',
      updatedByAdminId: params.adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...check.sanitized,
      visibility: 'public',
      updatedByAdminId: params.adminUser.uid,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Admin-only: atomically accepts a student's report AND publishes/updates the official
 * curated remark on that question (verbatim student remark, edited version, or custom admin remark).
 */
export async function acceptReportAndPublishRemarkAsAdmin(params: {
  adminUser: User;
  report: QuizQuestionReportRecord;
  remarkType: QuestionRemarkType;
  remarkText: string;
  sourceMode: QuestionRemarkSourceMode;
  creditReporter: boolean;
  isActive: boolean;
  adminResolutionNote: string;
}): Promise<{
  updatedReport: QuizQuestionReportRecord;
  publishedRemark: QuizQuestionRemarkRecord;
}> {
  const creditedUserName =
    params.creditReporter && params.sourceMode !== 'admin_custom'
      ? params.report.reporterName
      : '';

  const check = validateQuestionRemarkInput({
    questionKey: params.report.questionKey,
    subjectId: params.report.subjectId,
    quizDate: params.report.quizDate,
    questionNo: params.report.questionNo,
    questionSnippet: params.report.questionSnippet,
    remarkType: params.remarkType,
    remarkText: params.remarkText,
    sourceMode: params.sourceMode,
    creditedUserName,
    sourceReportId: params.report.id,
    isActive: params.isActive,
  });

  if (!check.valid || !check.sanitized) {
    throw new Error(check.error || 'Please check the remark text before publishing.');
  }

  const resolutionNote = sanitizeAdminResolutionNote(
    params.adminResolutionNote || 'Accepted and published as verified remark on this question.',
  );

  const reportRef = doc(db, REPORTS_COLLECTION, params.report.id);
  const remarkRef = doc(db, REMARKS_COLLECTION, check.sanitized.questionKey);
  const path = `${REMARKS_COLLECTION}/${check.sanitized.questionKey}`;
  const now = Date.now();

  try {
    const existingRemarkSnap = await getDoc(remarkRef);
    const batch = writeBatch(db);

    batch.update(reportRef, {
      status: 'accepted',
      adminResolutionNote: resolutionNote,
      updatedAt: serverTimestamp(),
    });

    if (existingRemarkSnap.exists()) {
      batch.update(remarkRef, {
        questionNo: check.sanitized.questionNo,
        questionSnippet: check.sanitized.questionSnippet,
        remarkType: check.sanitized.remarkType,
        remarkText: check.sanitized.remarkText,
        sourceMode: check.sanitized.sourceMode,
        creditedUserName: check.sanitized.creditedUserName,
        sourceReportId: check.sanitized.sourceReportId,
        isActive: check.sanitized.isActive,
        updatedByAdminId: params.adminUser.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(remarkRef, {
        ...check.sanitized,
        visibility: 'public',
        updatedByAdminId: params.adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      updatedReport: {
        ...params.report,
        status: 'accepted',
        adminResolutionNote: resolutionNote,
        updatedAtMs: now,
      },
      publishedRemark: {
        ...check.sanitized,
        visibility: 'public',
        updatedByAdminId: params.adminUser.uid,
        createdAtMs: existingRemarkSnap.exists()
          ? timestampToMs(existingRemarkSnap.data()?.createdAt)
          : now,
        updatedAtMs: now,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Admin-only: marks a report as accepted (e.g. duplicate of an already published remark,
 * or question already fixed in Drive JSON) or dismissed without modifying the published remark.
 */
export async function resolveReportStatusAsAdmin(params: {
  reportId: string;
  status: 'accepted' | 'dismissed' | 'pending';
  adminResolutionNote: string;
}): Promise<void> {
  const path = `${REPORTS_COLLECTION}/${params.reportId}`;
  try {
    await updateDoc(doc(db, REPORTS_COLLECTION, params.reportId), {
      status: params.status,
      adminResolutionNote: sanitizeAdminResolutionNote(params.adminResolutionNote),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteQuestionRemarkAsAdmin(questionKey: string): Promise<void> {
  const path = `${REMARKS_COLLECTION}/${questionKey}`;
  try {
    await deleteDoc(doc(db, REMARKS_COLLECTION, questionKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
