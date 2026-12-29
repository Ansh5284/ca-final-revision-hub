import type {
  McqQuestion,
  McqQuiz,
  QuizEvaluationResult,
  SubjectId,
} from '../types/archive';

const VALID_SUBJECTS: SubjectId[] = ['fr', 'audit', 'afm', 'idt', 'dt'];

const SUBJECT_NAMES: Record<SubjectId, string> = {
  fr: 'Financial Reporting',
  afm: 'Advanced Financial Management',
  audit: 'Advanced Audit',
  dt: 'Direct Taxes',
  idt: 'Indirect Taxes',
};

export interface QuizParseHints {
  subjectId?: SubjectId;
  fileName?: string;
  fileId?: string;
}

export interface QuizTopicSummary {
  topic: string;
  questionCount: number;
  dates: string[];
}

export function sanitizeQuizId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned || `quiz_${Date.now()}`;
}

function inferSubjectId(rawSubject: unknown, hints?: QuizParseHints): SubjectId {
  if (hints?.subjectId && VALID_SUBJECTS.includes(hints.subjectId)) {
    return hints.subjectId;
  }
  if (typeof rawSubject === 'string') {
    const lower = rawSubject.toLowerCase();
    if (VALID_SUBJECTS.includes(lower as SubjectId)) return lower as SubjectId;
    if (lower.includes('financial reporting') || lower.includes('ind as') || /\bfr\b/.test(lower)) {
      return 'fr';
    }
    if (
      lower.includes('financial management') ||
      lower.includes('afm') ||
      lower.includes('sfm') ||
      lower.includes('derivatives')
    ) {
      return 'afm';
    }
    if (lower.includes('audit') || /\bsa\s*\d{3}\b/.test(lower) || lower.includes('caro')) {
      return 'audit';
    }
    if (
      lower.includes('indirect') ||
      lower.includes('gst') ||
      lower.includes('customs') ||
      /\bidt\b/.test(lower)
    ) {
      return 'idt';
    }
    if (lower.includes('direct tax') || lower.includes('income tax') || /\bdt\b/.test(lower)) {
      return 'dt';
    }
  }
  return 'fr';
}

function extractIsoDate(rawDate: unknown, fileName?: string): string {
  const isoRegex = /\b(\d{4}-\d{2}-\d{2})\b/;
  if (typeof rawDate === 'string') {
    const m = rawDate.trim().match(isoRegex);
    if (m) return m[1];
  }
  if (fileName) {
    const m = fileName.match(isoRegex);
    if (m) return m[1];
  }
  return new Date().toISOString().slice(0, 10);
}

function parseOptionsAndCorrectIndex(
  rawOptions: unknown,
  rawCorrectAnswer: unknown,
  rawCorrectIndex: unknown,
): { options: string[]; optionLabels: string[]; correctOptionIndex: number } | null {
  let options: string[] = [];
  let optionLabels: string[] = [];

  if (Array.isArray(rawOptions)) {
    options = rawOptions.map((o) => String(o ?? '').trim()).filter(Boolean);
    optionLabels = options.map((_, i) => String.fromCharCode(65 + i));
  } else if (rawOptions && typeof rawOptions === 'object') {
    const entries = Object.entries(rawOptions as Record<string, unknown>)
      .map(([k, v]) => [k.trim().toUpperCase(), String(v ?? '').trim()] as const)
      .filter(([, v]) => v.length > 0)
      .sort(([a], [b]) => a.localeCompare(b));
    optionLabels = entries.map(([k]) => k);
    options = entries.map(([, v]) => v);
  }

  if (options.length < 2) return null;

  let correctIdx = -1;

  if (typeof rawCorrectAnswer === 'string' && rawCorrectAnswer.trim()) {
    const letter = rawCorrectAnswer.trim().toUpperCase();
    const labelPos = optionLabels.indexOf(letter);
    if (labelPos >= 0) {
      correctIdx = labelPos;
    } else if (/^[A-Z]$/.test(letter)) {
      const charIdx = letter.charCodeAt(0) - 65;
      if (charIdx >= 0 && charIdx < options.length) {
        correctIdx = charIdx;
      }
    }
  }

  if (correctIdx < 0 && rawCorrectIndex !== undefined && rawCorrectIndex !== null) {
    const numeric = Number(rawCorrectIndex);
    if (Number.isInteger(numeric) && numeric >= 0 && numeric < options.length) {
      correctIdx = numeric;
    }
  }

  if (correctIdx < 0 || correctIdx >= options.length) return null;

  return { options, optionLabels, correctOptionIndex: correctIdx };
}

function pickTopicLabel(item: Record<string, unknown>, fallbackTopic = 'General'): string {
  const candidates = [
    item.ind_as_tested,
    item.standard_tested,
    item.topic_tested,
    item.chapter_tested,
    item.sa_tested,
    item.section_tested,
    item.chapter,
    item.standardRef,
    item.module,
    item.topic,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return fallbackTopic;
}

function pickStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((v) => String(v ?? '').trim()).filter(Boolean);
}

function extractCarveOutQuestionNos(carveOuts: string[]): Set<string> {
  const set = new Set<string>();
  for (const line of carveOuts) {
    const matches = line.match(/\bQ\d+\b/gi);
    if (matches) {
      for (const m of matches) {
        set.add(m.toUpperCase());
      }
    }
  }
  return set;
}

/**
 * Safely parses and validates a JSON quiz payload uploaded to Google Drive.
 * Supports BOTH:
 * 1) The rich weekly CA Final JSON format (`metadata` + `case_study` with `sub_questions` + `standalone`,
 *    options as `{ A, B, C, D }`, `correct_answer`, `reason`, `Ind_AS_Focus`, `Carve_Outs_And_Carve_Ins_Tested`).
 * 2) The flat legacy JSON format (`questions: [{ question, options: [...], correctOptionIndex, explanation }]`).
 * Never throws on malformed JSON.
 */
export function parseQuizJson(
  rawInput: unknown,
  fallbackSourceLabel = 'Google Drive JSON',
  hints?: QuizParseHints,
): McqQuiz | null {
  try {
    const data = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
    if (!data || typeof data !== 'object') return null;

    const obj = data as Record<string, unknown>;
    if (!Array.isArray(obj.questions) || obj.questions.length === 0) return null;

    const meta =
      obj.metadata && typeof obj.metadata === 'object'
        ? (obj.metadata as Record<string, unknown>)
        : null;

    const subjectId = inferSubjectId(
      obj.subjectId || meta?.Subject || obj.subjectName,
      hints,
    );
    const subjectName =
      (typeof obj.subjectName === 'string' && obj.subjectName.trim()) ||
      SUBJECT_NAMES[subjectId];

    const publishedDate = extractIsoDate(
      meta?.Date || obj.publishedDate || obj.date,
      hints?.fileName,
    );

    const title =
      (typeof meta?.Quiz_Title === 'string' && meta.Quiz_Title.trim()) ||
      (typeof obj.title === 'string' && obj.title.trim()) ||
      `CA Final ${SUBJECT_NAMES[subjectId]} Weekly Quiz (${publishedDate})`;

    const carveOutsTested = pickStringArray(
      meta?.Carve_Outs_And_Carve_Ins_Tested || meta?.Key_Focus_Areas,
    );
    const carveOutQNos = extractCarveOutQuestionNos(carveOutsTested);

    const rawQuestions = obj.questions;
    const flattened: McqQuestion[] = [];
    const seenIds = new Set<string>();
    let caseStudyCount = 0;
    let caseStudyMcqCount = 0;
    let standaloneMcqCount = 0;

    const makeUniqueId = (candidate: string): string => {
      let base = candidate.trim().replace(/[^a-zA-Z0-9_-]+/g, '_') || `Q${flattened.length + 1}`;
      let unique = base;
      let suffix = 2;
      while (seenIds.has(unique)) {
        unique = `${base}_${suffix}`;
        suffix += 1;
      }
      seenIds.add(unique);
      return unique;
    };

    const rawTotalMarks = Number(meta?.Total_Marks ?? obj.totalMarks ?? 0);

    for (let idx = 0; idx < rawQuestions.length; idx += 1) {
      const entry = rawQuestions[idx];
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;

      // Case Study block with nested sub_questions
      if (item.type === 'case_study' && Array.isArray(item.sub_questions)) {
        const caseStudyId =
          typeof item.case_study_id === 'string' && item.case_study_id.trim()
            ? item.case_study_id.trim()
            : `CS${caseStudyCount + 1}`;
        const caseStudyTitle =
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : `Case Study ${caseStudyCount + 1}`;
        const caseScenario =
          typeof item.case_scenario === 'string' ? item.case_scenario.trim() : '';
        const caseTopics = pickStringArray(
          item.ind_as_covered ||
            item.topics_covered ||
            item.standards_covered ||
            item.chapters_covered,
        );

        let addedInCase = 0;
        for (let subIdx = 0; subIdx < item.sub_questions.length; subIdx += 1) {
          const subRaw = item.sub_questions[subIdx];
          if (!subRaw || typeof subRaw !== 'object') continue;
          const sub = subRaw as Record<string, unknown>;
          if (typeof sub.question !== 'string' || !sub.question.trim()) continue;

          const parsedOpts = parseOptionsAndCorrectIndex(
            sub.options,
            sub.correct_answer,
            sub.correctOptionIndex,
          );
          if (!parsedOpts) continue;

          const qNo =
            typeof sub.question_no === 'string' && sub.question_no.trim()
              ? sub.question_no.trim()
              : typeof sub.id === 'string' && sub.id.trim()
                ? sub.id.trim()
                : `Q${flattened.length + 1}`;
          const topic = pickTopicLabel(sub, caseTopics[0] || caseStudyTitle);
          const standardRef =
            (typeof sub.ind_as_tested === 'string' && sub.ind_as_tested.trim()) ||
            (typeof sub.standard_tested === 'string' && sub.standard_tested.trim()) ||
            (typeof sub.standardRef === 'string' && sub.standardRef.trim()) ||
            topic;
          const explanation =
            (typeof sub.reason === 'string' && sub.reason.trim()) ||
            (typeof sub.explanation === 'string' && sub.explanation.trim()) ||
            'Refer to the relevant ICAI Study Module provision.';
          const explicitMarks = Number(sub.marks);

          flattened.push({
            id: makeUniqueId(qNo),
            questionNo: qNo,
            marks: explicitMarks > 0 ? explicitMarks : 2,
            chapter: topic,
            standardRef,
            question: sub.question.trim(),
            options: parsedOpts.options,
            optionLabels: parsedOpts.optionLabels,
            correctOptionIndex: parsedOpts.correctOptionIndex,
            explanation,
            questionType: 'case_study',
            caseStudyId,
            caseStudyTitle,
            caseScenario,
            caseTopics,
            sourceQuizDate: publishedDate,
            sourceQuizTitle: title,
            isCarveOutTested: carveOutQNos.has(qNo.toUpperCase()),
          });
          addedInCase += 1;
          caseStudyMcqCount += 1;
        }
        if (addedInCase > 0) {
          caseStudyCount += 1;
        }
        continue;
      }

      // Standalone or flat legacy MCQ question
      if (typeof item.question !== 'string' || !item.question.trim()) continue;
      const parsedOpts = parseOptionsAndCorrectIndex(
        item.options,
        item.correct_answer,
        item.correctOptionIndex,
      );
      if (!parsedOpts) continue;

      const qNo =
        typeof item.question_no === 'string' && item.question_no.trim()
          ? item.question_no.trim()
          : typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `Q${flattened.length + 1}`;
      const topic = pickTopicLabel(item, 'General');
      const standardRef =
        (typeof item.ind_as_tested === 'string' && item.ind_as_tested.trim()) ||
        (typeof item.standard_tested === 'string' && item.standard_tested.trim()) ||
        (typeof item.standardRef === 'string' && item.standardRef.trim()) ||
        topic;
      const explanation =
        (typeof item.reason === 'string' && item.reason.trim()) ||
        (typeof item.explanation === 'string' && item.explanation.trim()) ||
        'Refer to the relevant ICAI Study Module provision.';
      const explicitMarks = Number(item.marks);

      flattened.push({
        id: makeUniqueId(qNo),
        questionNo: qNo,
        marks: explicitMarks > 0 ? explicitMarks : 2,
        chapter: topic,
        standardRef,
        question: item.question.trim(),
        options: parsedOpts.options,
        optionLabels: parsedOpts.optionLabels,
        correctOptionIndex: parsedOpts.correctOptionIndex,
        explanation,
        questionType: 'standalone',
        sourceQuizDate: publishedDate,
        sourceQuizTitle: title,
        isCarveOutTested: carveOutQNos.has(qNo.toUpperCase()),
      });
      standaloneMcqCount += 1;
    }

    if (flattened.length === 0) return null;

    // Build topicFocus map from metadata or derive dynamically from parsed questions
    const topicFocus: Record<string, string[]> = {};
    const rawFocus =
      meta?.Ind_AS_Focus || meta?.Topic_Focus || meta?.Standard_Focus || meta?.Chapter_Focus;
    if (rawFocus && typeof rawFocus === 'object' && !Array.isArray(rawFocus)) {
      for (const [topicKey, qList] of Object.entries(rawFocus as Record<string, unknown>)) {
        const cleanedTopic = topicKey.trim();
        if (!cleanedTopic) continue;
        const qNos = pickStringArray(qList);
        if (qNos.length > 0) {
          topicFocus[cleanedTopic] = qNos;
        }
      }
    }
    if (Object.keys(topicFocus).length === 0) {
      for (const q of flattened) {
        const key = q.chapter || q.standardRef || 'General';
        if (!topicFocus[key]) topicFocus[key] = [];
        topicFocus[key].push(q.questionNo || q.id);
      }
    }

    const computedTotalMarks = flattened.reduce((sum, q) => sum + q.marks, 0);
    const totalMarks = rawTotalMarks > 0 ? rawTotalMarks : computedTotalMarks;

    const rawQuizId =
      typeof obj.quizId === 'string' && obj.quizId.trim()
        ? obj.quizId.trim()
        : hints?.fileId
          ? `${subjectId}_${publishedDate}_${hints.fileId.slice(0, 12)}`
          : `${subjectId}_${publishedDate}`;

    return {
      quizId: sanitizeQuizId(rawQuizId),
      title,
      subjectId,
      subjectName,
      publishedDate,
      frequency: obj.frequency === 'daily' ? 'daily' : 'weekly',
      totalMarks,
      durationMinutes:
        Number(obj.durationMinutes) > 0
          ? Number(obj.durationMinutes)
          : Math.max(20, Math.round(flattened.length * 1.5)),
      sourceLabel: typeof obj.sourceLabel === 'string' ? obj.sourceLabel : fallbackSourceLabel,
      mode: 'date',
      structureSummary: {
        caseStudies: caseStudyCount,
        caseStudyMcqs: caseStudyMcqCount,
        standaloneMcqs: standaloneMcqCount,
      },
      topicFocus,
      carveOutsTested,
      questions: flattened,
    };
  } catch {
    return null;
  }
}

/**
 * Extracts all unique chapters / standards / modules across a subject's quizzes
 * with exact question counts and covered dates.
 */
export function extractQuizTopics(quizzes: McqQuiz[]): {
  topics: QuizTopicSummary[];
  carveOutCount: number;
  totalQuestionPool: number;
} {
  const map = new Map<string, { count: number; dates: Set<string> }>();
  let carveOutCount = 0;
  let totalQuestionPool = 0;

  for (const quiz of quizzes) {
    for (const q of quiz.questions) {
      totalQuestionPool += 1;
      if (q.isCarveOutTested) carveOutCount += 1;

      const label = (q.standardRef || q.chapter || 'General').trim();
      const existing = map.get(label) || { count: 0, dates: new Set<string>() };
      existing.count += 1;
      existing.dates.add(quiz.publishedDate);
      map.set(label, existing);
    }
  }

  const topics: QuizTopicSummary[] = Array.from(map.entries())
    .map(([topic, data]) => ({
      topic,
      questionCount: data.count,
      dates: Array.from(data.dates).sort(),
    }))
    .sort((a, b) => {
      // Sort Ind AS / SA / Chapter numbers naturally when present
      const numA = a.topic.match(/\d+/);
      const numB = b.topic.match(/\d+/);
      if (numA && numB && a.topic.replace(/\d+.*/, '') === b.topic.replace(/\d+.*/, '')) {
        return Number(numA[0]) - Number(numB[0]);
      }
      return b.questionCount - a.questionCount || a.topic.localeCompare(b.topic);
    });

  return { topics, carveOutCount, totalQuestionPool };
}

/**
 * Groups questions so sub-questions sharing the same (sourceQuizDate, caseStudyId)
 * appear consecutively, keeping case scenarios clean and never repeated awkwardly.
 */
function groupCaseStudyQuestionsTogether(questions: McqQuestion[]): McqQuestion[] {
  const groups: McqQuestion[][] = [];
  const groupIndexByKey = new Map<string, number>();

  for (const q of questions) {
    if (q.questionType === 'case_study' && q.caseStudyId) {
      const key = `${q.sourceQuizDate || ''}::${q.caseStudyId}`;
      const existingIdx = groupIndexByKey.get(key);
      if (existingIdx !== undefined) {
        groups[existingIdx].push(q);
      } else {
        groupIndexByKey.set(key, groups.length);
        groups.push([q]);
      }
    } else {
      groups.push([q]);
    }
  }

  return groups.flat();
}

function makeScopedQuestion(q: McqQuestion, quiz: McqQuiz): McqQuestion {
  const dateTag = quiz.publishedDate.replace(/-/g, '');
  return {
    ...q,
    id: sanitizeQuizId(`${dateTag}_${q.id}`),
    caseStudyId: q.caseStudyId ? `${dateTag}_${q.caseStudyId}` : undefined,
    sourceQuizDate: quiz.publishedDate,
    sourceQuizTitle: quiz.title,
  };
}

/**
 * Builds a focused Chapter / Standard / Module quiz from all loaded quizzes of a subject.
 * Preserves each case-study question's full scenario so no question loses context.
 */
export function buildChapterQuiz(
  quizzes: McqQuiz[],
  options: {
    subjectId: SubjectId;
    subjectName: string;
    selectedTopics: string[];
    carveOutsOnly?: boolean;
    maxQuestions?: number;
    questionPredicate?: (question: McqQuestion) => boolean;
  },
): McqQuiz | null {
  const topicSet = new Set(options.selectedTopics.map((t) => t.trim().toLowerCase()));
  const pool: McqQuestion[] = [];

  // Sort quizzes newest first
  const sortedQuizzes = [...quizzes].sort((a, b) => b.publishedDate.localeCompare(a.publishedDate));

  for (const quiz of sortedQuizzes) {
    for (const q of quiz.questions) {
      if (options.carveOutsOnly && !q.isCarveOutTested) continue;
      if (topicSet.size > 0) {
        const matchesDirect =
          topicSet.has((q.standardRef || '').trim().toLowerCase()) ||
          topicSet.has((q.chapter || '').trim().toLowerCase());
        const matchesTopicFocus = Object.entries(quiz.topicFocus || {}).some(
          ([focusTopic, qNos]) =>
            topicSet.has(focusTopic.trim().toLowerCase()) &&
            qNos.some(
              (no) =>
                no.toUpperCase() === (q.questionNo || q.id).toUpperCase(),
            ),
        );
        if (!matchesDirect && !matchesTopicFocus) continue;
      }
      const scoped = makeScopedQuestion(q, quiz);
      if (options.questionPredicate && !options.questionPredicate(scoped)) continue;
      pool.push(scoped);
    }
  }

  if (pool.length === 0) return null;

  const sliced =
    options.maxQuestions && options.maxQuestions > 0
      ? pool.slice(0, options.maxQuestions)
      : pool;
  const ordered = groupCaseStudyQuestionsTogether(sliced);

  const labelParts: string[] = [];
  if (options.selectedTopics.length > 0) {
    labelParts.push(
      options.selectedTopics.length <= 3
        ? options.selectedTopics.join(', ')
        : `${options.selectedTopics.slice(0, 3).join(', ')} +${options.selectedTopics.length - 3} more`,
    );
  }
  if (options.carveOutsOnly) {
    labelParts.push('Carve-Outs & Carve-Ins');
  }
  const filterLabel = labelParts.join(' · ') || 'Selected Chapters';
  const todayIso = new Date().toISOString().slice(0, 10);
  const totalMarks = ordered.reduce((sum, q) => sum + q.marks, 0);

  return {
    quizId: sanitizeQuizId(`chapter_${options.subjectId}_${Date.now()}`),
    title: `${options.subjectName} — ${filterLabel}`,
    subjectId: options.subjectId,
    subjectName: options.subjectName,
    publishedDate: todayIso,
    frequency: 'custom',
    mode: 'chapter',
    filterLabel,
    totalMarks,
    durationMinutes: Math.max(10, Math.round(ordered.length * 1.5)),
    sourceLabel: `Chapter & Standard Mix (${ordered.length} Qs)`,
    questions: ordered,
  };
}

/**
 * Builds a Random Quiz by sampling questions across multiple randomly shuffled quiz dates.
 * Keeps case-study scenarios intact and groups questions from the same case study consecutively.
 */
export function buildRandomQuiz(
  quizzes: McqQuiz[],
  options: {
    subjectId: SubjectId;
    subjectName: string;
    questionCount: number;
    questionPredicate?: (question: McqQuestion) => boolean;
    rng?: () => number;
  },
): McqQuiz | null {
  const rng = options.rng || Math.random;
  if (quizzes.length === 0) return null;

  const pool: McqQuestion[] = [];
  for (const quiz of quizzes) {
    for (const q of quiz.questions) {
      const scoped = makeScopedQuestion(q, quiz);
      if (options.questionPredicate && !options.questionPredicate(scoped)) continue;
      pool.push(scoped);
    }
  }

  if (pool.length === 0) return null;

  // Fisher-Yates shuffle across the combined cross-date pool
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const targetCount = Math.max(1, Math.min(options.questionCount, shuffled.length));
  const picked = groupCaseStudyQuestionsTogether(shuffled.slice(0, targetCount));

  const distinctDates = Array.from(
    new Set(picked.map((q) => q.sourceQuizDate).filter(Boolean) as string[]),
  ).sort();

  const filterLabel =
    distinctDates.length > 1
      ? `Random ${picked.length} Qs from ${distinctDates.length} dates`
      : `Random ${picked.length} Qs`;
  const todayIso = new Date().toISOString().slice(0, 10);
  const totalMarks = picked.reduce((sum, q) => sum + q.marks, 0);

  return {
    quizId: sanitizeQuizId(`random_${options.subjectId}_${Date.now()}`),
    title: `${options.subjectName} — Random Revision Mix`,
    subjectId: options.subjectId,
    subjectName: options.subjectName,
    publishedDate: todayIso,
    frequency: 'custom',
    mode: 'random',
    filterLabel,
    totalMarks,
    durationMinutes: Math.max(10, Math.round(picked.length * 1.5)),
    sourceLabel: filterLabel,
    questions: picked,
  };
}

/**
 * Reconstructs a saved custom (random/chapter) quiz from a QuizAttemptRecord's `questionIds`
 * so a student can review their past random/chapter attempt with full scenarios and reasons.
 */
export function reconstructQuizFromQuestionIds(
  quizzes: McqQuiz[],
  meta: {
    quizId: string;
    quizTitle: string;
    subjectId: SubjectId;
    subjectName: string;
    quizDate: string;
    mode: 'date' | 'chapter' | 'random';
    filterLabel: string;
    questionIds: string[];
  },
): McqQuiz | null {
  const byId = new Map<string, McqQuestion>();
  for (const quiz of quizzes) {
    for (const q of quiz.questions) {
      const scoped = makeScopedQuestion(q, quiz);
      byId.set(scoped.id, scoped);
      // Also allow matching direct ID for date-wise quizzes
      if (!byId.has(q.id)) {
        byId.set(q.id, q);
      }
    }
  }

  const resolved: McqQuestion[] = [];
  for (const qId of meta.questionIds) {
    const found = byId.get(qId);
    if (found) resolved.push(found);
  }
  if (resolved.length === 0) return null;

  const totalMarks = resolved.reduce((sum, q) => sum + q.marks, 0);
  return {
    quizId: meta.quizId,
    title: meta.quizTitle,
    subjectId: meta.subjectId,
    subjectName: meta.subjectName,
    publishedDate: meta.quizDate,
    frequency: meta.mode === 'date' ? 'weekly' : 'custom',
    mode: meta.mode,
    filterLabel: meta.filterLabel,
    totalMarks,
    durationMinutes: Math.max(10, Math.round(resolved.length * 1.5)),
    sourceLabel: meta.filterLabel || 'Saved Attempt',
    questions: resolved,
  };
}

/**
 * Deterministically evaluates a student's MCQ quiz answers and returns
 * per-question reasoning & aggregate mark totals.
 */
export function evaluateMcqQuiz(
  quiz: McqQuiz,
  answers: Record<string, number>,
): QuizEvaluationResult {
  let totalMarks = 0;
  let earnedMarks = 0;
  let correctCount = 0;
  let attemptedCount = 0;

  const details = quiz.questions.map((q) => {
    totalMarks += q.marks;
    const hasSelected = Object.prototype.hasOwnProperty.call(answers, q.id);
    const selectedIndex = hasSelected ? answers[q.id] : null;
    if (selectedIndex !== null) {
      attemptedCount += 1;
    }
    const isCorrect = selectedIndex === q.correctOptionIndex;
    const awarded = isCorrect ? q.marks : 0;
    if (isCorrect) {
      correctCount += 1;
      earnedMarks += awarded;
    }
    return {
      questionId: q.id,
      selectedIndex,
      correctIndex: q.correctOptionIndex,
      isCorrect,
      earnedMarks: awarded,
      maxMarks: q.marks,
      explanation: q.explanation,
    };
  });

  const percentage = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;

  return {
    totalMarks,
    earnedMarks,
    percentage,
    correctCount,
    attemptedCount,
    totalQuestions: quiz.questions.length,
    details,
  };
}
