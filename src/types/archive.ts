export type SubjectId = 'fr' | 'audit' | 'afm' | 'idt' | 'dt';

export type ArtifactCategory =
  | 'module'
  | 'slides'
  | 'infographic'
  | 'audio'
  | 'video'
  | 'practice_qa'
  | 'suggested_answers'
  | 'quiz_json'
  | 'descriptive_json'
  | 'other';

export type ChapterSectionKind =
  | 'chapter'
  | 'suggested_answers'
  | 'practice_questions'
  | 'general';

export type SubjectReadiness = 'complete' | 'in_progress' | 'upcoming';

export interface SubjectMeta {
  id: SubjectId;
  paperCode: string;
  name: string;
  shortName: string;
  driveFolderMatchNames: string[];
  description: string;
  defaultReadiness: SubjectReadiness;
}

export interface DriveRawItem {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  size?: string;
  modifiedTime?: string;
  pathSegments: string[]; // Folder path from subject root down to parent folder (excluding file name)
}

export interface DemoStudySection {
  heading: string;
  points: string[];
  standardNote?: string;
}

export interface RevisionArtifact {
  id: string;
  subjectId: SubjectId;
  title: string;
  rawFileName: string;
  category: ArtifactCategory;
  mimeType: string;
  chapterKey: string;
  chapterNumber: number | null;
  chapterTitle: string;
  standards: string[];
  folderBreadcrumb: string[];
  subTopic?: string | null;
  sizeBytes: number | null;
  modifiedTime?: string;
  /** View-only Google Drive preview URL (null for unhostable ICAI module PDFs) */
  drivePreviewUrl: string | null;
  /** External official portal URL (e.g., ICAI BOS Study Material page) when the file is intentionally not hosted here */
  externalRedirectUrl?: string | null;
  source: 'drive_public' | 'drive_oauth' | 'demo';
  /** Rich local demo preview payload used only when live Drive folders are not yet linked */
  demoContent?: {
    summary: string;
    keyFormulaOrProvision?: string;
    sections?: DemoStudySection[];
    imageUrl?: string;
    svgDiagramId?: 'indas115_five_step';
    durationLabel?: string;
    mediaChapters?: Array<{ timestamp: string; label: string }>;
  };
}

export interface ChapterGroup {
  chapterKey: string;
  chapterNumber: number | null;
  title: string;
  subjectId: SubjectId;
  sectionKind: ChapterSectionKind;
  partLabel?: string | null;
  standards: string[];
  modules: RevisionArtifact[];
  slides: RevisionArtifact[];
  infographics: RevisionArtifact[];
  audioOverviews: RevisionArtifact[];
  videoOverviews: RevisionArtifact[];
  practiceQa: RevisionArtifact[];
  revisionVisuals: RevisionArtifact[]; // Combined slides & infographics
  otherFiles: RevisionArtifact[];
  allArtifacts: RevisionArtifact[];
}

export interface ViewerWindowInstance {
  windowId: string;
  artifact: RevisionArtifact;
  chapter: ChapterGroup;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  isMaximized: boolean;
  isMinimized: boolean;
}

export interface SubjectArchive {
  meta: SubjectMeta;
  folderId: string | null;
  chapters: ChapterGroup[];
  quizFiles: RevisionArtifact[];
  descriptiveFiles: RevisionArtifact[];
  totalArtifacts: number;
  readiness: SubjectReadiness;
  source: 'drive_public' | 'drive_oauth' | 'demo';
  lastSyncedAt: string | null;
}

export interface SearchResultGroup {
  subjectId: SubjectId;
  subjectName: string;
  subjectShortName: string;
  chapter: ChapterGroup;
  matchedArtifacts: RevisionArtifact[];
  relatedChapterArtifacts: RevisionArtifact[];
  matchReasons: string[];
  relevanceScore: number;
}

export interface McqQuestion {
  id: string;
  questionNo?: string;
  marks: number;
  chapter: string;
  standardRef: string;
  question: string;
  options: string[];
  optionLabels?: string[];
  correctOptionIndex: number;
  explanation: string;
  questionType?: 'case_study' | 'standalone';
  caseStudyId?: string;
  caseStudyTitle?: string;
  caseScenario?: string;
  caseTopics?: string[];
  sourceQuizDate?: string;
  sourceQuizTitle?: string;
  isCarveOutTested?: boolean;
}

export interface McqQuiz {
  quizId: string;
  title: string;
  subjectId: SubjectId;
  subjectName: string;
  publishedDate: string;
  frequency: 'daily' | 'weekly' | 'custom';
  totalMarks: number;
  durationMinutes: number;
  sourceLabel: string;
  mode?: 'date' | 'chapter' | 'random';
  filterLabel?: string;
  structureSummary?: {
    caseStudies: number;
    caseStudyMcqs: number;
    standaloneMcqs: number;
  };
  topicFocus?: Record<string, string[]>;
  carveOutsTested?: string[];
  questions: McqQuestion[];
}

export interface QuizEvaluationResult {
  totalMarks: number;
  earnedMarks: number;
  percentage: number;
  correctCount: number;
  attemptedCount: number;
  totalQuestions: number;
  details: Array<{
    questionId: string;
    selectedIndex: number | null;
    correctIndex: number;
    isCorrect: boolean;
    earnedMarks: number;
    maxMarks: number;
    explanation: string;
  }>;
}

export type QuizAttemptMode = 'date' | 'chapter' | 'random';
export type QuizAttemptStatus = 'in_progress' | 'completed';

export interface QuizAttemptRecord {
  id: string;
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
  createdAtMs: number;
  updatedAtMs: number;
}

export type QuestionIssueCategory =
  | 'wrong_answer'
  | 'ambiguous_question'
  | 'outdated_law'
  | 'calculation_error'
  | 'other';

export type QuestionReportStatus = 'pending' | 'accepted' | 'dismissed';

export type QuestionRemarkType =
  | 'answer_correction'
  | 'exception'
  | 'clarification'
  | 'errata';

export type QuestionRemarkSourceMode =
  | 'user_verified'
  | 'admin_modified'
  | 'admin_custom';

export interface QuizQuestionReportRecord {
  id: string;
  questionKey: string;
  subjectId: SubjectId;
  quizDate: string;
  questionNo: string;
  questionSnippet: string;
  standardRef: string;
  issueCategory: QuestionIssueCategory;
  concernText: string;
  reporterId: string;
  reporterName: string;
  status: QuestionReportStatus;
  adminResolutionNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface QuizQuestionRemarkRecord {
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
  visibility: 'public';
  updatedByAdminId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DescriptiveWorkingNote {
  wn_no: string;
  title: string;
  calculation_and_table: string;
}

export interface DescriptiveSuggestedAnswer {
  applicable_provisions: string[];
  working_notes: DescriptiveWorkingNote[];
  main_solution: string;
  assumptions_and_alternatives?: string[];
}

export interface DescriptiveMarkingSchemeStep {
  step_no: number;
  component: string;
  marks: number;
}

export interface DescriptiveMandatoryStep {
  step: string;
  expected_value_or_treatment: string;
  max_marks: number;
  partial_credit_rule?: string;
}

export interface DescriptiveTrapCheck {
  trap_description: string;
  correct_treatment: string;
  penalty_if_missed?: string;
}

export interface DescriptiveMarkingRubric {
  weightage_breakdown?: Record<string, number>;
  mandatory_steps_for_ai_analysis?: DescriptiveMandatoryStep[];
  provision_references?: string[];
  mandatory_keywords?: string[];
  nil_item_and_trap_checks?: DescriptiveTrapCheck[];
  presentation_criteria?: string[];
  common_student_errors?: string[];
}

export interface DescriptiveQuestion {
  id: string;
  subjectId: SubjectId;
  subjectName: string;
  chapter: string;
  /** Internal syllabus hint used only for AI rubric evaluation — never displayed as an exam reference cheat-sheet */
  standardRef: string;
  standardsTested?: string[];
  marks: number;
  recommendedMinutes: number;
  title: string;
  /** Question group reference, e.g. Q1, Q2 */
  questionNo?: string;
  /** Exact sub-part reference, e.g. Q1(a), Q2(b) */
  questionRef?: string;
  /** Sub-part letter, e.g. a, b, c */
  subPartId?: string;
  /** Parent question title when part of a multi-part integrated question */
  parentTitle?: string;
  /** Common case scenario shared across Q1(a), Q1(b), etc. */
  commonScenario?: string;
  prompt: string;
  expectedKeyPoints: string[];
  suggestedAnswer?: DescriptiveSuggestedAnswer;
  markingScheme?: DescriptiveMarkingSchemeStep[];
  markingRubric?: DescriptiveMarkingRubric;
  sourceTestId?: string;
  sourceTestDate?: string;
  sourceTestTitle?: string;
  isCustom?: boolean;
}

export interface DescriptiveTestPaper {
  testId: string;
  title: string;
  subjectId: SubjectId;
  subjectName: string;
  publishedDate: string;
  totalMarks: number;
  timeAllowedMinutes: number;
  totalQuestions: number;
  patternNote?: string;
  sourceLabel: string;
  mode?: 'date' | 'standard' | 'random' | 'single' | 'selected';
  filterLabel?: string;
  standardsAndChaptersTested?: Record<string, string[]>;
  carveOutsTested?: string[];
  /** Flattened ordered list of every sub-part (each sub-part is one clean answer sheet page) */
  questions: DescriptiveQuestion[];
}

export interface DescriptiveRubricItem {
  criterion: string;
  maxMarks: number;
  awardedMarks: number;
  status: 'met' | 'partial' | 'missed';
  comment: string;
}

export interface DescriptiveEvaluation {
  totalMarks: number;
  awardedMarks: number;
  overallSummary: string;
  presentationFeedback?: string;
  missingConcepts?: string[];
  rubric: DescriptiveRubricItem[];
  icaiSuggestedApproach?: string;
}

export type DescriptiveAnswerMode = 'typed' | 'pdf' | 'images';

export interface DescriptiveAttachmentMeta {
  attachmentIndex: number;
  fileName: string;
  mimeType: string;
  originalSizeBytes: number;
  chunkCount: number;
  ivHex: string;
}

export interface PreparedAnswerAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array;
  base64Data: string;
  previewUrl?: string;
  sourceVaultEntryId?: string;
  savedAtIso?: string;
}

export interface EncryptedVaultEntryMeta {
  id: string;
  ownerId: string;
  ownerEmailHash: string;
  subjectId: SubjectId;
  questionId: string;
  mode: DescriptiveAnswerMode;
  encryptionAlgo: 'AES-256-GCM-PBKDF2' | 'AES-256-GCM-WRAPPED';
  saltHex: string;
  payloadIvHex: string;
  encryptedPayload: string;
  chunkCount: number;
  totalCipherBytes: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DecryptedVaultPayload {
  questionId: string;
  questionTitle: string;
  questionPrompt: string;
  subjectId: SubjectId;
  subjectName: string;
  maxMarks: number;
  mode: DescriptiveAnswerMode;
  typedAnswer?: string;
  canvasBlocks?: Array<Record<string, unknown>>;
  savedVariables?: Array<{
    id: string;
    name: string;
    value: number;
    unit: string;
    formulaNote: string;
    createdAt: string;
  }>;
  attachmentsMeta: DescriptiveAttachmentMeta[];
  evaluation?: DescriptiveEvaluation;
  savedAt: string;
}

export interface DescriptiveSubmission {
  id: string;
  questionId: string;
  questionTitle: string;
  subjectName: string;
  studentName: string;
  mode: DescriptiveAnswerMode;
  typedAnswer?: string;
  pdfFileName?: string;
  pdfSizeKb?: number;
  attachmentsMeta?: DescriptiveAttachmentMeta[];
  submittedAt: string;
  status: 'evaluated_ai' | 'saved_encrypted_vault' | 'evaluated_sample';
  isEncryptedVault?: boolean;
  evaluation?: DescriptiveEvaluation;
}

export interface FeedbackSubmission {
  id: string;
  name: string;
  attempt: string;
  subject: string;
  rating: number;
  category: string;
  message: string;
  submittedAt: string;
  deliveryMode: 'apps_script_sheet' | 'preview_local';
}

export type ChapterSuggestionCategory =
  | 'missing_topic'
  | 'correction'
  | 'more_examples'
  | 'audio_request'
  | 'other';

export type ChapterSuggestionStatus = 'new' | 'reviewed' | 'archived';

export interface ChapterSuggestionRecord {
  id: string;
  subjectId: SubjectId;
  chapterKey: string;
  chapterTitle: string;
  suggestionCategory: ChapterSuggestionCategory;
  suggestionText: string;
  authorId: string;
  authorName: string;
  status: ChapterSuggestionStatus;
  createdAtMs: number;
  updatedAtMs: number;
}
