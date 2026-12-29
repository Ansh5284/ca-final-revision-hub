import type {
  DecryptedVaultPayload,
  DescriptiveQuestion,
  DescriptiveTestPaper,
  EncryptedVaultEntryMeta,
  SubjectId,
} from '../types/archive';
import { normalizeVaultQuestionKey } from './descriptiveVaultHydration';
import { toIsoDateString } from './quizCalendar';

export type DescriptiveQuestionStatus = 'unanswered' | 'saved_pending' | 'evaluated';

export interface QuestionVaultStatusInfo {
  status: DescriptiveQuestionStatus;
  entry: EncryptedVaultEntryMeta | null;
  payload: DecryptedVaultPayload | null;
  awardedMarks: number | null;
  totalMarks: number | null;
  savedAtMs: number | null;
  mode: EncryptedVaultEntryMeta['mode'] | null;
  hasAttachedFiles: boolean;
  /** True when a vault entry exists but could not be inspected yet (vault locked / legacy passkey) */
  metadataLocked: boolean;
}

export interface DescriptiveStatusFilterSet {
  unanswered: boolean;
  saved_pending: boolean;
  evaluated: boolean;
}

export interface DescriptiveCalendarDayCell {
  isoDate: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  tests: DescriptiveTestPaper[];
  totalQuestions: number;
  evaluatedCount: number;
  pendingCount: number;
  unansweredCount: number;
}

export interface VaultDateGroup {
  dateKey: string; // YYYY-MM-DD or 'custom'
  label: string;
  entries: EncryptedVaultEntryMeta[];
  evaluatedCount: number;
  pendingCount: number;
}

/**
 * Builds a fast lookup map from normalized questionId -> latest vault entry + 3-state status:
 * - 'evaluated': saved in Private Vault AND AI evaluation report exists
 * - 'saved_pending': saved in Private Vault (PDF/photos/typed) with NO AI evaluation yet
 * - 'unanswered': not in map
 */
export function buildQuestionStatusMap(
  vaultEntries: EncryptedVaultEntryMeta[],
  decryptedPayloadsById: Record<string, DecryptedVaultPayload>,
): Record<string, QuestionVaultStatusInfo> {
  // Sort newest first so the latest submission wins for each questionId,
  // while preferring an evaluated entry if two saves happened closely or preferring newest overall.
  const sorted = [...vaultEntries].sort(
    (a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs),
  );

  const byKey = new Map<string, EncryptedVaultEntryMeta[]>();
  for (const entry of sorted) {
    const key = normalizeVaultQuestionKey(entry.questionId);
    if (!key) continue;
    const list = byKey.get(key) || [];
    list.push(entry);
    byKey.set(key, list);
  }

  const result: Record<string, QuestionVaultStatusInfo> = {};

  for (const [key, list] of byKey.entries()) {
    // Pick newest entry; if newest has no decrypted evaluation yet, check if an evaluated entry exists
    const newest = list[0];
    const newestPayload = decryptedPayloadsById[newest.id] || null;

    let chosenEntry = newest;
    let chosenPayload = newestPayload;

    if (!newestPayload?.evaluation) {
      const evaluatedMatch = list.find((e) => Boolean(decryptedPayloadsById[e.id]?.evaluation));
      // Only prefer older evaluated entry if newest is older or same; actually newest attempt reflects latest state,
      // EXCEPT when user saved a PDF earlier and evaluated it (which updates the same entry in place).
      // If user has multiple entries for same question, prefer the newest evaluated entry if one exists so status shows graded.
      if (evaluatedMatch) {
        chosenEntry = evaluatedMatch;
        chosenPayload = decryptedPayloadsById[evaluatedMatch.id] || null;
      }
    }

    const hasEval = Boolean(chosenPayload?.evaluation);
    const metadataLocked = !chosenPayload;

    result[key] = {
      status: hasEval ? 'evaluated' : 'saved_pending',
      entry: chosenEntry,
      payload: chosenPayload,
      awardedMarks: chosenPayload?.evaluation ? chosenPayload.evaluation.awardedMarks : null,
      totalMarks: chosenPayload?.evaluation ? chosenPayload.evaluation.totalMarks : null,
      savedAtMs: chosenEntry.updatedAtMs || chosenEntry.createdAtMs,
      mode: chosenEntry.mode,
      hasAttachedFiles: chosenEntry.chunkCount > 0,
      metadataLocked,
    };
  }

  return result;
}

export function getQuestionStatusInfo(
  questionId: string,
  statusMap: Record<string, QuestionVaultStatusInfo>,
): QuestionVaultStatusInfo {
  const key = normalizeVaultQuestionKey(questionId);
  const found = statusMap[key];
  if (found) return found;
  return {
    status: 'unanswered',
    entry: null,
    payload: null,
    awardedMarks: null,
    totalMarks: null,
    savedAtMs: null,
    mode: null,
    hasAttachedFiles: false,
    metadataLocked: false,
  };
}

export function filterQuestionsByStatus(
  questions: DescriptiveQuestion[],
  statusMap: Record<string, QuestionVaultStatusInfo>,
  filters: DescriptiveStatusFilterSet,
): DescriptiveQuestion[] {
  return questions.filter((q) => {
    const info = getQuestionStatusInfo(q.id, statusMap);
    return Boolean(filters[info.status]);
  });
}

export function countQuestionsByStatus(
  questions: DescriptiveQuestion[],
  statusMap: Record<string, QuestionVaultStatusInfo>,
): { total: number; unanswered: number; saved_pending: number; evaluated: number } {
  let unanswered = 0;
  let saved_pending = 0;
  let evaluated = 0;

  for (const q of questions) {
    const info = getQuestionStatusInfo(q.id, statusMap);
    if (info.status === 'evaluated') evaluated += 1;
    else if (info.status === 'saved_pending') saved_pending += 1;
    else unanswered += 1;
  }

  return {
    total: questions.length,
    unanswered,
    saved_pending,
    evaluated,
  };
}

export function getInitialDescriptiveCalendarMonth(
  tests: DescriptiveTestPaper[],
  fallbackTodayIso?: string,
): { year: number; monthIndex: number } {
  const dates = tests
    .map((t) => t.publishedDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const anchor = dates[dates.length - 1] || fallbackTodayIso || new Date().toISOString().slice(0, 10);
  const [y, m] = anchor.split('-').map(Number);
  return { year: y || 2026, monthIndex: Math.max(0, Math.min(11, (m || 1) - 1)) };
}

/**
 * Builds a clean Sunday-to-Saturday month grid annotated with published descriptive tests
 * and per-date counts of evaluated, saved-pending-AI, and unanswered sub-parts.
 */
export function buildDescriptiveCalendarMonthGrid(
  year: number,
  monthIndex: number,
  tests: DescriptiveTestPaper[],
  statusMap: Record<string, QuestionVaultStatusInfo>,
  todayIso?: string,
): DescriptiveCalendarDayCell[] {
  const today = todayIso || new Date().toISOString().slice(0, 10);

  const testsByDate = new Map<string, DescriptiveTestPaper[]>();
  for (const t of tests) {
    const list = testsByDate.get(t.publishedDate) || [];
    list.push(t);
    testsByDate.set(t.publishedDate, list);
  }

  const firstDayUtc = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDayUtc.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const totalCells = startWeekday + daysInMonth > 35 ? 42 : 35;

  const cells: DescriptiveCalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayOffset = i - startWeekday + 1;
    const cellDate = new Date(Date.UTC(year, monthIndex, dayOffset));
    const cellYear = cellDate.getUTCFullYear();
    const cellMonth = cellDate.getUTCMonth();
    const cellDay = cellDate.getUTCDate();
    const isoDate = toIsoDateString(cellYear, cellMonth, cellDay);

    const dayTests = testsByDate.get(isoDate) || [];
    const dayQuestions = dayTests.flatMap((t) => t.questions);
    const counts = countQuestionsByStatus(dayQuestions, statusMap);

    cells.push({
      isoDate,
      dayOfMonth: cellDay,
      inCurrentMonth: cellMonth === monthIndex,
      isToday: isoDate === today,
      tests: dayTests,
      totalQuestions: counts.total,
      evaluatedCount: counts.evaluated,
      pendingCount: counts.saved_pending,
      unansweredCount: counts.unanswered,
    });
  }

  return cells;
}

/**
 * Groups Private Vault entries by the source test's published date (or saved date for custom questions),
 * with optional subject, status, and text search filtering so the Vault stays clean even with 100+ items.
 */
export function groupVaultEntriesByDate(params: {
  entries: EncryptedVaultEntryMeta[];
  decryptedPayloadsById: Record<string, DecryptedVaultPayload>;
  allTests: DescriptiveTestPaper[];
  subjectFilter: SubjectId | 'all';
  statusFilter: 'all' | 'evaluated' | 'saved_pending';
  searchQuery?: string;
}): VaultDateGroup[] {
  const questionDateByKey = new Map<string, string>();
  const questionTitleByKey = new Map<string, string>();
  for (const test of params.allTests) {
    for (const q of test.questions) {
      const k = normalizeVaultQuestionKey(q.id);
      if (k) {
        if (test.publishedDate && /^\d{4}-\d{2}-\d{2}$/.test(test.publishedDate)) {
          questionDateByKey.set(k, test.publishedDate);
        }
        questionTitleByKey.set(k, `${q.questionRef || ''} ${q.title} ${q.standardRef}`.trim());
      }
    }
  }

  const query = (params.searchQuery || '').trim().toLowerCase();
  const groupMap = new Map<string, EncryptedVaultEntryMeta[]>();

  for (const entry of params.entries) {
    if (params.subjectFilter !== 'all' && entry.subjectId !== params.subjectFilter) {
      continue;
    }

    const dec = params.decryptedPayloadsById[entry.id];
    const hasEval = Boolean(dec?.evaluation);
    if (params.statusFilter === 'evaluated' && !hasEval) continue;
    if (params.statusFilter === 'saved_pending' && hasEval) continue;

    const normKey = normalizeVaultQuestionKey(entry.questionId);
    if (query) {
      const haystack = [
        dec?.questionTitle || '',
        dec?.subjectName || '',
        entry.subjectId,
        entry.questionId,
        questionTitleByKey.get(normKey) || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) continue;
    }

    const testDate = questionDateByKey.get(normKey);
    const savedDateIso = new Date(entry.createdAtMs).toISOString().slice(0, 10);
    const groupKey = testDate || (entry.questionId.startsWith('custom_') ? 'custom' : savedDateIso);

    const list = groupMap.get(groupKey) || [];
    list.push(entry);
    groupMap.set(groupKey, list);
  }

  const keys = Array.from(groupMap.keys()).sort((a, b) => {
    if (a === 'custom') return 1;
    if (b === 'custom') return -1;
    return b.localeCompare(a);
  });

  return keys.map((dateKey) => {
    const entries = (groupMap.get(dateKey) || []).sort(
      (a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs),
    );
    let evaluatedCount = 0;
    let pendingCount = 0;
    for (const e of entries) {
      if (params.decryptedPayloadsById[e.id]?.evaluation) evaluatedCount += 1;
      else pendingCount += 1;
    }
    return {
      dateKey,
      label: dateKey === 'custom' ? 'Custom Questions' : dateKey,
      entries,
      evaluatedCount,
      pendingCount,
    };
  });
}
