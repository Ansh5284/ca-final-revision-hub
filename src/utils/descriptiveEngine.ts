/**
 * Pure Descriptive Test Parser, Search, Filtering, Random Test Generator & Exam Timer Engine.
 * Supports Gemini-generated JSON tests saved in Google Drive > Subject > Descriptive folders.
 */
import { SUBJECT_MAP } from '../config/driveConfig';
import type {
  DescriptiveMarkingRubric,
  DescriptiveMarkingSchemeStep,
  DescriptiveQuestion,
  DescriptiveSuggestedAnswer,
  DescriptiveTestPaper,
  SubjectId,
} from '../types/archive';

export const STANDARD_MINUTES_PER_MARK = 2.5;

export interface DescriptiveTopicBucket {
  topic: string;
  count: number;
  totalMarks: number;
  testDates: string[];
}

function inferSubjectIdFromText(text: string, fallback: SubjectId = 'fr'): SubjectId {
  const lower = text.toLowerCase();
  if (/\b(ind\s*as|financial\s*reporting|paper\s*1|\bfr\b)\b/i.test(lower)) return 'fr';
  if (/\b(afm|sfm|advanced\s*financial\s*management|forex|derivatives|paper\s*2)\b/i.test(lower))
    return 'afm';
  if (/\b(audit|auditing|assurance|sqc|caro|\bsa\s*\d{3}|paper\s*3)\b/i.test(lower)) return 'audit';
  if (/\b(indirect\s*tax|gst|customs|cgst|igst|idt|paper\s*5)\b/i.test(lower)) return 'idt';
  if (/\b(direct\s*tax|income\s*tax|international\s*tax|\bdt\b|paper\s*4)\b/i.test(lower)) return 'dt';
  return fallback;
}

function extractDateFromText(text: string): string {
  const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/(\d{2})[-._](\d{2})[-._](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return new Date().toISOString().slice(0, 10);
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

function buildKeyPointsFromRubric(
  suggestedAnswer?: DescriptiveSuggestedAnswer,
  markingScheme?: DescriptiveMarkingSchemeStep[],
  markingRubric?: DescriptiveMarkingRubric,
): string[] {
  const points: string[] = [];

  if (markingRubric?.mandatory_steps_for_ai_analysis) {
    for (const step of markingRubric.mandatory_steps_for_ai_analysis) {
      if (step.step && step.expected_value_or_treatment) {
        points.push(`${step.step}: ${step.expected_value_or_treatment}`);
      } else if (step.step) {
        points.push(step.step);
      }
    }
  }

  if (points.length === 0 && markingScheme) {
    for (const s of markingScheme) {
      if (s.component) {
        points.push(`${s.component} (${s.marks} marks)`);
      }
    }
  }

  if (points.length === 0 && suggestedAnswer?.applicable_provisions) {
    points.push(...suggestedAnswer.applicable_provisions.slice(0, 6));
  }

  return points.slice(0, 12);
}

/**
 * Computes exam timer duration in seconds:
 * - Full JSON test with explicit time_allowed_minutes -> uses exact JSON minutes * 60.
 * - Individual question / sub-part / filtered set / custom question -> 2.5 minutes per mark.
 */
export function computeDescriptiveTimerSeconds(params: {
  selectedMarks: number;
  testTimeMinutes?: number | null;
  isFullTest?: boolean;
}): number {
  if (
    params.isFullTest &&
    typeof params.testTimeMinutes === 'number' &&
    Number.isFinite(params.testTimeMinutes) &&
    params.testTimeMinutes > 0
  ) {
    return Math.round(params.testTimeMinutes * 60);
  }
  const safeMarks = Math.max(1, Number(params.selectedMarks) || 4);
  return Math.round(safeMarks * STANDARD_MINUTES_PER_MARK * 60);
}

export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parses a Gemini-generated Descriptive Test JSON into a normalized DescriptiveTestPaper.
 * Supports both the rich multi-part integrated test format (`metadata` + `questions[].sub_parts[]`)
 * and simpler flat question lists.
 */
export function parseDescriptiveTestJson(
  rawTextOrObj: string | Record<string, unknown>,
  sourceLabel = 'Drive JSON',
  context?: { subjectId?: SubjectId; fileName?: string; fileId?: string },
): DescriptiveTestPaper | null {
  let parsed: Record<string, unknown>;
  if (typeof rawTextOrObj === 'string') {
    const cleaned = rawTextOrObj
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!cleaned) return null;
    try {
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (rawTextOrObj && typeof rawTextOrObj === 'object') {
    parsed = rawTextOrObj;
  } else {
    return null;
  }

  const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
  if (rawQuestions.length === 0) return null;

  const metadata = (parsed.metadata && typeof parsed.metadata === 'object'
    ? parsed.metadata
    : {}) as Record<string, unknown>;

  const rawSubjectStr = String(metadata.subject || parsed.subject || '');
  const subjectId =
    context?.subjectId ||
    inferSubjectIdFromText(`${rawSubjectStr} ${context?.fileName || ''}`, 'fr');
  const subjectMeta = SUBJECT_MAP[subjectId];
  const publishedDate =
    typeof metadata.date === 'string' && metadata.date.trim()
      ? extractDateFromText(metadata.date.trim())
      : extractDateFromText(context?.fileName || sourceLabel);

  const testTitle =
    typeof metadata.test_title === 'string' && metadata.test_title.trim()
      ? metadata.test_title.trim()
      : typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim()
        : `${subjectMeta.shortName} Descriptive Test (${publishedDate})`;

  const testId =
    context?.fileId ||
    `${subjectId}_desc_${publishedDate}_${testTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28)}`;

  const flattened: DescriptiveQuestion[] = [];

  for (let qIdx = 0; qIdx < rawQuestions.length; qIdx++) {
    const qObj = rawQuestions[qIdx] as Record<string, unknown>;
    if (!qObj || typeof qObj !== 'object') continue;

    const questionNo = String(qObj.question_no || `Q${qIdx + 1}`).trim();
    const parentTitle = String(qObj.title || `${questionNo} Descriptive Problem`).trim();
    const parentStandards = normalizeStringArray(qObj.standards_and_chapters);
    const commonScenario =
      typeof qObj.common_scenario === 'string' ? qObj.common_scenario.trim() : undefined;

    const subParts = Array.isArray(qObj.sub_parts) ? qObj.sub_parts : null;

    if (subParts && subParts.length > 0) {
      for (let sIdx = 0; sIdx < subParts.length; sIdx++) {
        const sp = subParts[sIdx] as Record<string, unknown>;
        if (!sp || typeof sp !== 'object') continue;
        const prompt = String(sp.question_text || sp.prompt || '').trim();
        if (!prompt) continue;

        const subPartId = String(sp.sub_part_id || String.fromCharCode(97 + sIdx)).trim();
        const questionRef = String(sp.question_ref || `${questionNo}(${subPartId})`).trim();
        const marks = Math.max(1, Number(sp.marks) || 5);
        const standardsTested = normalizeStringArray(sp.standards_tested);
        const combinedStandards =
          standardsTested.length > 0 ? standardsTested : parentStandards;

        const suggestedAnswer =
          sp.suggested_answer && typeof sp.suggested_answer === 'object'
            ? (sp.suggested_answer as DescriptiveSuggestedAnswer)
            : undefined;
        const markingScheme = Array.isArray(sp.marking_scheme)
          ? (sp.marking_scheme as DescriptiveMarkingSchemeStep[])
          : undefined;
        const markingRubric =
          sp.marking_rubric && typeof sp.marking_rubric === 'object'
            ? (sp.marking_rubric as DescriptiveMarkingRubric)
            : undefined;

        const expectedKeyPoints = buildKeyPointsFromRubric(
          suggestedAnswer,
          markingScheme,
          markingRubric,
        );

        flattened.push({
          id: `${testId}__${questionRef.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          subjectId,
          subjectName: subjectMeta.name,
          chapter: combinedStandards.join(', ') || parentTitle,
          standardRef: combinedStandards.join(', ') || parentTitle,
          standardsTested: combinedStandards,
          marks,
          recommendedMinutes: Math.round(marks * STANDARD_MINUTES_PER_MARK),
          title: `${questionRef} · ${parentTitle}`,
          questionNo,
          questionRef,
          subPartId,
          parentTitle,
          commonScenario,
          prompt,
          expectedKeyPoints,
          suggestedAnswer,
          markingScheme,
          markingRubric,
          sourceTestId: testId,
          sourceTestDate: publishedDate,
          sourceTestTitle: testTitle,
        });
      }
    } else {
      // Single-part flat question fallback
      const prompt = String(qObj.question_text || qObj.prompt || '').trim();
      if (!prompt) continue;
      const marks = Math.max(1, Number(qObj.marks || qObj.total_marks) || 6);
      const standardsTested =
        normalizeStringArray(qObj.standards_tested).length > 0
          ? normalizeStringArray(qObj.standards_tested)
          : parentStandards;
      const suggestedAnswer =
        qObj.suggested_answer && typeof qObj.suggested_answer === 'object'
          ? (qObj.suggested_answer as DescriptiveSuggestedAnswer)
          : undefined;
      const markingScheme = Array.isArray(qObj.marking_scheme)
        ? (qObj.marking_scheme as DescriptiveMarkingSchemeStep[])
        : undefined;
      const markingRubric =
        qObj.marking_rubric && typeof qObj.marking_rubric === 'object'
          ? (qObj.marking_rubric as DescriptiveMarkingRubric)
          : undefined;

      flattened.push({
        id: `${testId}__${questionNo.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        subjectId,
        subjectName: subjectMeta.name,
        chapter: standardsTested.join(', ') || parentTitle,
        standardRef: standardsTested.join(', ') || parentTitle,
        standardsTested,
        marks,
        recommendedMinutes: Math.round(marks * STANDARD_MINUTES_PER_MARK),
        title: `${questionNo} · ${parentTitle}`,
        questionNo,
        questionRef: questionNo,
        parentTitle,
        commonScenario,
        prompt,
        expectedKeyPoints: buildKeyPointsFromRubric(suggestedAnswer, markingScheme, markingRubric),
        suggestedAnswer,
        markingScheme,
        markingRubric,
        sourceTestId: testId,
        sourceTestDate: publishedDate,
        sourceTestTitle: testTitle,
      });
    }
  }

  if (flattened.length === 0) return null;

  const computedTotalMarks = flattened.reduce((sum, q) => sum + q.marks, 0);
  const totalMarks = Number(metadata.total_marks) || computedTotalMarks;
  const timeAllowedMinutes =
    Number(metadata.time_allowed_minutes) ||
    Math.round(totalMarks * STANDARD_MINUTES_PER_MARK);

  const standardsAndChaptersTested =
    metadata.standards_and_chapters_tested &&
    typeof metadata.standards_and_chapters_tested === 'object'
      ? (metadata.standards_and_chapters_tested as Record<string, string[]>)
      : undefined;

  return {
    testId,
    title: testTitle,
    subjectId,
    subjectName: subjectMeta.name,
    publishedDate,
    totalMarks,
    timeAllowedMinutes,
    totalQuestions: Number(metadata.total_questions) || rawQuestions.length,
    patternNote: typeof metadata.pattern_note === 'string' ? metadata.pattern_note : undefined,
    sourceLabel,
    mode: 'date',
    standardsAndChaptersTested,
    carveOutsTested: normalizeStringArray(metadata.carve_outs_and_carve_ins_tested),
    questions: flattened,
  };
}

/**
 * Extracts all unique chapters / standards across loaded descriptive tests for a subject.
 */
export function extractDescriptiveTopics(tests: DescriptiveTestPaper[]): DescriptiveTopicBucket[] {
  const map = new Map<
    string,
    { topic: string; questionIds: Set<string>; totalMarks: number; dates: Set<string> }
  >();

  for (const test of tests) {
    for (const q of test.questions) {
      const tags =
        q.standardsTested && q.standardsTested.length > 0
          ? q.standardsTested
          : [q.standardRef || q.chapter].filter(Boolean);

      for (const rawTag of tags) {
        const clean = rawTag.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        let bucket = map.get(key);
        if (!bucket) {
          bucket = {
            topic: clean,
            questionIds: new Set(),
            totalMarks: 0,
            dates: new Set(),
          };
          map.set(key, bucket);
        }
        if (!bucket.questionIds.has(q.id)) {
          bucket.questionIds.add(q.id);
          bucket.totalMarks += q.marks;
        }
        if (test.publishedDate) bucket.dates.add(test.publishedDate);
      }
    }
  }

  return Array.from(map.values())
    .map((b) => ({
      topic: b.topic,
      count: b.questionIds.size,
      totalMarks: b.totalMarks,
      testDates: Array.from(b.dates).sort().reverse(),
    }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic, undefined, { numeric: true }));
}

function normalizeTopicLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches a topic/standard label against candidate text using alphanumeric token
 * boundaries so "Ind AS 2" matches "Ind AS 2" or "Ind AS 2 - Inventories",
 * NEVER "Ind AS 21", "Ind AS 23", "Ind AS 24", "Ind AS 27", "Ind AS 28", or "Ind AS 102".
 */
export function matchesTopicBoundary(candidateText: string, targetTopic: string): boolean {
  const normalizedCandidate = normalizeTopicLabel(candidateText);
  const normalizedTarget = normalizeTopicLabel(targetTopic);
  if (!normalizedCandidate || !normalizedTarget) return false;
  if (normalizedCandidate === normalizedTarget) return true;

  const pattern = escapeRegExp(normalizedTarget).replace(/\s+/g, '\\s+');
  const re = new RegExp(`(^|[^a-z0-9])${pattern}(?=$|[^a-z0-9])`, 'i');
  return re.test(normalizedCandidate);
}

function getQuestionTopicTags(q: DescriptiveQuestion): string[] {
  if (q.standardsTested && q.standardsTested.length > 0) {
    return q.standardsTested;
  }
  return [q.standardRef, q.chapter].filter(Boolean);
}

/**
 * Authoritative topic matcher shared by single-topic and multi-topic drill builders.
 * Evaluates strictly against the sub-part's own standard/chapter tags (never leaking
 * sibling standards from a shared multi-part parent title) with token-boundary safety.
 */
export function doesQuestionMatchTopic(q: DescriptiveQuestion, topic: string): boolean {
  const tags = getQuestionTopicTags(q);
  return tags.some((tag) => matchesTopicBoundary(tag, topic));
}

const STANDARD_CODE_QUERY_RE =
  /^(?:ind\s*as|as|sa|sre|sae|srs|sqc|section|sec|chapter|ch|paper)\s+\d+[a-z]?$/i;

/**
 * Searches descriptive sub-parts across all tests by chapter, standard, title, scenario, or prompt.
 * Uses alphanumeric boundary matching for standard/number queries (so "Ind AS 2" never returns "Ind AS 23").
 */
export function searchDescriptiveSubParts(
  tests: DescriptiveTestPaper[],
  query: string,
): DescriptiveQuestion[] {
  const q = normalizeTopicLabel(query);
  const all = tests.flatMap((t) => t.questions);
  if (!q) return all;

  const isStandardCodeQuery = STANDARD_CODE_QUERY_RE.test(q);
  const terms = q.split(/\s+/).filter(Boolean);

  return all.filter((item) => {
    const haystack = [
      item.title,
      item.parentTitle || '',
      item.questionRef || '',
      item.chapter,
      item.standardRef,
      ...(item.standardsTested || []),
      item.commonScenario || '',
      item.prompt,
      item.sourceTestDate || '',
      item.sourceTestTitle || '',
    ]
      .join(' ')
      .toLowerCase();

    if (isStandardCodeQuery) {
      return matchesTopicBoundary(haystack, q);
    }

    return terms.every((term) =>
      /^\d+[a-z]?$/.test(term)
        ? matchesTopicBoundary(haystack, term)
        : haystack.includes(term),
    );
  });
}

/**
 * Builds an on-demand practice paper filtered to a specific standard or chapter across all dates.
 * Timer automatically uses standard 2.5 minutes per mark.
 */
export function buildStandardFilteredDescriptiveTest(
  tests: DescriptiveTestPaper[],
  standardOrChapter: string,
  subjectId: SubjectId,
): DescriptiveTestPaper | null {
  const target = standardOrChapter.trim();
  if (!target) return null;

  const matched = tests
    .flatMap((t) => t.questions)
    .filter((q) => doesQuestionMatchTopic(q, target));

  if (matched.length === 0) return null;
  const totalMarks = matched.reduce((sum, q) => sum + q.marks, 0);
  const subjectMeta = SUBJECT_MAP[subjectId];

  return {
    testId: `std_${subjectId}_${target.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    title: `${standardOrChapter} — Focused Descriptive Drill`,
    subjectId,
    subjectName: subjectMeta.name,
    publishedDate: new Date().toISOString().slice(0, 10),
    totalMarks,
    timeAllowedMinutes: Math.round(totalMarks * STANDARD_MINUTES_PER_MARK),
    totalQuestions: matched.length,
    sourceLabel: `Standard Filter · ${matched.length} sub-part${matched.length === 1 ? '' : 's'}`,
    mode: 'standard',
    filterLabel: standardOrChapter,
    questions: matched,
  };
}

/**
 * Builds a randomized descriptive practice paper across all dates for a subject.
 * Uses Fisher-Yates shuffle (accepts optional deterministic rng for tests).
 */
export function buildRandomDescriptiveTest(
  tests: DescriptiveTestPaper[],
  subjectId: SubjectId,
  count: number,
  rng: () => number = Math.random,
): DescriptiveTestPaper | null {
  const pool = tests.flatMap((t) => t.questions);
  if (pool.length === 0) return null;

  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  const picked = copy.slice(0, Math.min(Math.max(1, count), copy.length));
  const totalMarks = picked.reduce((sum, q) => sum + q.marks, 0);
  const subjectMeta = SUBJECT_MAP[subjectId];

  return {
    testId: `random_${subjectId}_${Date.now()}`,
    title: `Random Mix (${picked.length} Questions across All Dates)`,
    subjectId,
    subjectName: subjectMeta.name,
    publishedDate: new Date().toISOString().slice(0, 10),
    totalMarks,
    timeAllowedMinutes: Math.round(totalMarks * STANDARD_MINUTES_PER_MARK),
    totalQuestions: picked.length,
    sourceLabel: 'Random Mix · All Dates',
    mode: 'random',
    filterLabel: `Random ${picked.length}`,
    questions: picked,
  };
}

/**
 * Builds an on-demand practice paper filtered to one or more standards/chapters across all dates.
 * Deduplicates questions that match multiple selected standards and sets timer at 2.5 min/mark.
 */
export function buildMultiStandardDescriptiveTest(
  tests: DescriptiveTestPaper[],
  selectedTopics: string[],
  subjectId: SubjectId,
): DescriptiveTestPaper | null {
  const normalizedTargets = Array.from(
    new Set(
      selectedTopics
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
  if (normalizedTargets.length === 0) return null;

  const seenIds = new Set<string>();
  const matched: DescriptiveQuestion[] = [];

  for (const test of tests) {
    for (const q of test.questions) {
      if (seenIds.has(q.id)) continue;
      const hits = normalizedTargets.some((target) => doesQuestionMatchTopic(q, target));
      if (hits) {
        seenIds.add(q.id);
        matched.push(q);
      }
    }
  }

  if (matched.length === 0) return null;
  const totalMarks = matched.reduce((sum, q) => sum + q.marks, 0);
  const subjectMeta = SUBJECT_MAP[subjectId];
  const label =
    normalizedTargets.length <= 2
      ? normalizedTargets.join(' + ')
      : `${normalizedTargets.slice(0, 2).join(', ')} +${normalizedTargets.length - 2} more`;

  return {
    testId: `std_${subjectId}_${normalizedTargets
      .map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '_'))
      .join('__')
      .slice(0, 64)}`,
    title: `${label} — Descriptive Drill`,
    subjectId,
    subjectName: subjectMeta.name,
    publishedDate: new Date().toISOString().slice(0, 10),
    totalMarks,
    timeAllowedMinutes: Math.round(totalMarks * STANDARD_MINUTES_PER_MARK),
    totalQuestions: matched.length,
    sourceLabel: `${normalizedTargets.length} Chapter${normalizedTargets.length === 1 ? '' : 's'} · ${matched.length} sub-part${matched.length === 1 ? '' : 's'}`,
    mode: 'standard',
    filterLabel: label,
    questions: matched,
  };
}

/**
 * Builds a custom practice set from any user-checked subset of questions/sub-parts across all loaded tests.
 * Deduplicates by question ID while preserving natural paper order and sets timer at 2.5 min/mark.
 */
export function buildSelectedQuestionsDescriptiveTest(
  tests: DescriptiveTestPaper[],
  selectedQuestionIds: string[],
  subjectId: SubjectId,
): DescriptiveTestPaper | null {
  const idSet = new Set(selectedQuestionIds.filter(Boolean));
  if (idSet.size === 0) return null;

  const seen = new Set<string>();
  const picked: DescriptiveQuestion[] = [];

  for (const test of tests) {
    for (const q of test.questions) {
      if (idSet.has(q.id) && !seen.has(q.id)) {
        seen.add(q.id);
        picked.push(q);
      }
    }
  }

  if (picked.length === 0) return null;
  if (picked.length === 1) {
    return buildSingleQuestionTestPaper(picked[0]);
  }

  const totalMarks = picked.reduce((sum, q) => sum + q.marks, 0);
  const subjectMeta = SUBJECT_MAP[subjectId];

  return {
    testId: `selected_${subjectId}_${Date.now()}`,
    title: `Selected Questions (${picked.length} Sub-parts)`,
    subjectId,
    subjectName: subjectMeta.name,
    publishedDate: new Date().toISOString().slice(0, 10),
    totalMarks,
    timeAllowedMinutes: Math.round(totalMarks * STANDARD_MINUTES_PER_MARK),
    totalQuestions: picked.length,
    sourceLabel: `Custom Selection · ${picked.length} sub-parts`,
    mode: 'selected',
    filterLabel: `${picked.length} Selected`,
    questions: picked,
  };
}

export type StudioSplitOrientation = 'vertical' | 'horizontal';
export type StudioSplitPreset = 'question' | 'balanced' | 'canvas';

export const STUDIO_SPLIT_MIN_PERCENT = 10;
export const STUDIO_SPLIT_MAX_PERCENT = 94;

/**
 * Clamps the resizable Question-vs-Canvas split percentage safely within interactive bounds.
 */
export function clampStudioSplitPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 36;
  return Math.round(
    Math.min(STUDIO_SPLIT_MAX_PERCENT, Math.max(STUDIO_SPLIT_MIN_PERCENT, percent)) * 10,
  ) / 10;
}

/**
 * Returns ergonomic split percentages for quick presets:
 * - 'question': Full Question / Notebook reading mode (92% question, 8% slim footer bar)
 * - 'balanced': Standard working split (38% top / 44% left)
 * - 'canvas': Focused writing space (14% compact question, 86% canvas)
 */
export function getStudioSplitPresetPercent(
  preset: StudioSplitPreset,
  orientation: StudioSplitOrientation,
): number {
  if (preset === 'question') return 92;
  if (preset === 'canvas') return orientation === 'horizontal' ? 24 : 14;
  return orientation === 'horizontal' ? 44 : 38;
}

/**
 * Wraps a single selected question or sub-part into a focused single-item paper
 * with timer set at standard 2.5 minutes per mark.
 */
export function buildSingleQuestionTestPaper(question: DescriptiveQuestion): DescriptiveTestPaper {
  return {
    testId: `single_${question.id}`,
    title: question.title,
    subjectId: question.subjectId,
    subjectName: question.subjectName,
    publishedDate: question.sourceTestDate || new Date().toISOString().slice(0, 10),
    totalMarks: question.marks,
    timeAllowedMinutes: Math.round(question.marks * STANDARD_MINUTES_PER_MARK),
    totalQuestions: 1,
    sourceLabel: question.isCustom ? 'Custom Question' : 'Selected Question',
    mode: 'single',
    questions: [question],
  };
}
