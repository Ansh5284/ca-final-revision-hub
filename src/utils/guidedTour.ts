export type TourPageId =
  | 'library'
  | 'library_viewer'
  | 'doubts'
  | 'quiz'
  | 'quiz_runner'
  | 'descriptive'
  | 'descriptive_studio'
  | 'descriptive_calculator'
  | 'descriptive_batch';

export type PopoverPlacement = 'bottom' | 'top' | 'right' | 'left' | 'center';

export interface TourStep {
  id: string;
  title: string;
  body: string;
  tip?: string;
  /** CSS selector(s) in priority order. First visible element in DOM is spotlighted. */
  selectors: string[];
  placement?: PopoverPlacement;
}

export interface TourPageConfig {
  id: TourPageId;
  pageLabel: string;
  steps: TourStep[];
}

export interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface PopoverSize {
  width: number;
  height: number;
}

export interface ComputedPopoverPosition {
  top: number;
  left: number;
  placement: PopoverPlacement;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface ActiveTourContextInput {
  activeSection: 'library' | 'doubts' | 'quiz' | 'descriptive' | 'feedback';
  hasVisibleViewerWindow: boolean;
  quizRunnerActive: boolean;
  descriptiveInStudio: boolean;
  descriptiveCalcOpen: boolean;
  descriptiveBatchOpen: boolean;
}

export const TOUR_STORAGE_PREFIX = 'ca_final_guided_tour_v2:';

/**
 * Resolves the most specific currently loaded screen context so tutorials only
 * spotlight controls that are actually visible on screen right now.
 */
export function resolveActiveTourContext(input: ActiveTourContextInput): TourPageId | null {
  if (input.hasVisibleViewerWindow) {
    return 'library_viewer';
  }
  if (input.activeSection === 'descriptive') {
    if (input.descriptiveBatchOpen) return 'descriptive_batch';
    if (input.descriptiveCalcOpen) return 'descriptive_calculator';
    if (input.descriptiveInStudio) return 'descriptive_studio';
    return 'descriptive';
  }
  if (input.activeSection === 'quiz') {
    return input.quizRunnerActive ? 'quiz_runner' : 'quiz';
  }
  if (input.activeSection === 'library') return 'library';
  if (input.activeSection === 'doubts') return 'doubts';
  return null;
}

export const TOUR_DEFINITIONS: Record<TourPageId, TourPageConfig> = {
  library: {
    id: 'library',
    pageLabel: 'Study Library',
    steps: [
      {
        id: 'lib-subjects-search',
        title: 'Switch Subjects & Search Instantly',
        body: 'Switch between FR, AFM, Audit, DT, and IDT here. Press "/" anywhere to jump to the search bar and find any chapter, Ind AS / SA standard, or file within the selected paper.',
        selectors: ['[data-tour="library-subjects"]'],
        placement: 'bottom',
      },
      {
        id: 'lib-filters',
        title: 'Filter by Material Type or Chapter',
        body: 'Use these filter chips to isolate Slide Decks, Infographics, Audio Overviews, Modules & Notes, or Practice Q&A—or pick a single chapter from the left sidebar.',
        selectors: ['[data-tour="library-filters"]'],
        placement: 'bottom',
      },
      {
        id: 'lib-open-artifact',
        title: 'Open Revision Artifacts View-Only',
        body: 'Click Preview on any slide deck, infographic, note, or bare standard to read it in a floating view-only window. Copyrighted ICAI Study Modules open directly on the official icai.org portal.',
        selectors: ['[data-tour="library-first-card"]', '[data-tour="library-cards-grid"]'],
        placement: 'bottom',
      },
      {
        id: 'lib-multi-window',
        title: 'Open Multiple Files Side-by-Side',
        body: 'You are not limited to one file at a time—click Preview on several slides, notes, or infographics to open multiple windows together and compare concepts side-by-side.',
        selectors: ['[data-tour="library-cards-grid"]'],
        placement: 'top',
      },
      {
        id: 'lib-audio-background',
        title: 'Background Audio & Queueing',
        body: 'Click Listen on any Audio Overview to play it in the persistent bottom bar while you read slides, check doubts, or solve quizzes. Click Queue (+) to line up multiple tracks with playback speed controls.',
        selectors: ['[data-tour="library-audio-card"]', '[data-tour="library-filters"]'],
        placement: 'bottom',
      },
      {
        id: 'lib-chapter-suggest',
        title: 'Chapter-Wise Private Suggestions',
        body: 'Notice a missing topic, typo, or revision request for a specific chapter? Click Suggest on any chapter header to send a private chapter-tagged note straight to the admin.',
        selectors: ['[data-tour="library-suggest-btn"]'],
        placement: 'left',
      },
      {
        id: 'lib-feedback-page',
        title: 'General Site Feedback Anytime',
        body: 'Have broader ideas, feature requests, or bug reports for the website? Open the Feedback page in the top navigation bar anytime to share them directly.',
        selectors: ['[data-tour="nav-feedback"]'],
        placement: 'bottom',
      },
    ],
  },

  library_viewer: {
    id: 'library_viewer',
    pageLabel: 'Artifact Viewer',
    steps: [
      {
        id: 'viewer-prev-next',
        title: 'Switch Chapter Files with Left & Right Arrows',
        body: 'Use these Previous and Next arrows—or press the Left (←) and Right (→) keys on your keyboard—to flip straight to the next slide deck, infographic, or note inside this chapter without closing the viewer.',
        selectors: ['[data-tour="viewer-prev-next"]', '[data-tour="viewer-header"]'],
        placement: 'bottom',
      },
      {
        id: 'viewer-chapter-rail',
        title: 'Chapter Files Sidebar & Quick Switcher',
        body: 'Toggle the chapter sidebar to jump directly to any sibling file, switch to another chapter inside the same viewer, or send chapter Audio Overviews straight to the background player.',
        selectors: [
          '[data-tour="viewer-rail-toggle"]',
          '[data-tour="viewer-rail"]',
          '[data-tour="viewer-header"]',
        ],
        placement: 'bottom',
      },
      {
        id: 'viewer-window-controls',
        title: 'Drag, Minimize, Fullscreen or Move to New Tab',
        body: 'Drag the title bar to arrange multiple open artifacts side-by-side, minimize a window to the bottom dock, expand to fullscreen, or click New tab to give it its own dedicated view-only browser tab.',
        selectors: ['[data-tour="viewer-window-actions"]', '[data-tour="viewer-header"]'],
        placement: 'bottom',
      },
      {
        id: 'viewer-surface',
        title: 'Focused View-Only Reading',
        body: 'Scroll naturally through your notes, slides, or bare standards here. You can keep audio playing in the background and open additional Library files anytime.',
        selectors: ['[data-tour="viewer-body"]', '[data-tour="viewer-header"]'],
        placement: 'top',
      },
    ],
  },

  doubts: {
    id: 'doubts',
    pageLabel: 'Doubt Community',
    steps: [
      {
        id: 'doubts-post',
        title: 'Post a Chapter-Specific Doubt',
        body: 'Click Ask a Doubt to post your question. Tag the Subject, Chapter, and relevant Ind AS / SA / Section so fellow students and the admin can find and answer it faster.',
        selectors: ['[data-tour="doubts-ask-btn"]'],
        placement: 'bottom',
      },
      {
        id: 'doubts-filter-search',
        title: 'Filter by Subject or Standard',
        body: 'Narrow the community feed by paper or search for any keyword, chapter title, or standard number to see if your question has already been answered.',
        selectors: ['[data-tour="doubts-filters"]'],
        placement: 'bottom',
      },
      {
        id: 'doubts-stages',
        title: 'Stages of Doubt Solving',
        body: 'Every thread moves through clear stages: 1) Open — newly posted and accepting peer explanations; 2) Peer Discussion & Verified Answer — students reply and the admin can pin the best explanation as Verified; 3) Resolved — marked solved once your doubt is cleared.',
        tip: 'Tip: Use the All / Open / Resolved toggle here to focus on unanswered doubts or browse already solved concepts.',
        selectors: ['[data-tour="doubts-status-filter"]', '[data-tour="doubts-filters"]'],
        placement: 'bottom',
      },
      {
        id: 'doubts-thread-reply',
        title: 'Read, Reply & Mark Resolved',
        body: 'Select any doubt thread to read peer replies and post your own explanation. Once your question is answered satisfactorily, click Mark Resolved right inside the thread header.',
        selectors: ['[data-tour="doubts-workspace"]'],
        placement: 'top',
      },
      {
        id: 'doubts-feedback-page',
        title: 'Need to Share Site Feedback?',
        body: 'Doubts is for CA Final study concepts. For general app suggestions, bug reports, or new feature ideas, visit the Feedback tab in the top bar anytime.',
        selectors: ['[data-tour="nav-feedback"]'],
        placement: 'bottom',
      },
    ],
  },

  quiz: {
    id: 'quiz',
    pageLabel: 'Weekly Pop Quiz',
    steps: [
      {
        id: 'quiz-modes',
        title: 'Three Ways to Practice MCQs',
        body: 'Switch between Date-Wise Calendar for published weekly quizzes, Chapter / Standard Quiz for targeted topic drills, and Random Quiz for cross-date exam mixes.',
        selectors: ['[data-tour="quiz-mode-tabs"]'],
        placement: 'bottom',
      },
      {
        id: 'quiz-calendar',
        title: 'Date-Wise Calendar',
        body: 'Highlighted dates mark published weekly quizzes for the selected subject. Click any date to start a quiz, review past scores, or resume a saved draft.',
        selectors: ['[data-tour="quiz-calendar"]', '[data-tour="quiz-mode-tabs"]'],
        placement: 'right',
      },
      {
        id: 'quiz-chapter-selection',
        title: 'Chapter & Standard Selection',
        body: 'Open Chapter / Standard Quiz to pick specific standards across all weekly tests. Filter by Unanswered, Saved Draft, or Submitted (Reattempt) so already-solved questions never clutter your drill.',
        selectors: ['[data-tour="quiz-tab-chapter"]', '[data-tour="quiz-mode-tabs"]'],
        placement: 'bottom',
      },
      {
        id: 'quiz-random-selection',
        title: 'Random Cross-Date Mix',
        body: 'Use Random Quiz to pull a fresh mixed set of MCQs across multiple published dates—automatically keeping linked case-study scenarios together.',
        selectors: ['[data-tour="quiz-tab-random"]', '[data-tour="quiz-mode-tabs"]'],
        placement: 'bottom',
      },
      {
        id: 'quiz-reopen-and-reviews',
        title: 'Reopen Saved Quizzes & Admin Reviews',
        body: 'Saved drafts and completed scores appear right in this quiz bar so you can resume or review anytime. Questions with verified Admin Reviews carry official clarifications for amendments or ICAI nuances—and once you open a quiz, you can also suggest a review on any question.',
        selectors: [
          '[data-tour="quiz-date-panel"]',
          '[data-tour="quiz-tab-admin-reviews"]',
          '[data-tour="quiz-header"]',
        ],
        placement: 'left',
      },
      {
        id: 'quiz-feedback-page',
        title: 'Feedback Page Anytime',
        body: 'Want to request specific quiz chapters or report a general site issue? Head over to the Feedback page in the top navigation bar anytime.',
        selectors: ['[data-tour="nav-feedback"]'],
        placement: 'bottom',
      },
    ],
  },

  quiz_runner: {
    id: 'quiz_runner',
    pageLabel: 'Active Pop Quiz',
    steps: [
      {
        id: 'runner-timer-nav',
        title: 'Countdown Timer & Question Navigator',
        body: 'Track your exam pace with the adjustable timer (pause, reset, or set custom minutes) and jump to any MCQ from the numbered Question Navigator grid. Amber dots flag questions that have an official Admin Remark.',
        selectors: ['[data-tour="quiz-runner-navigator"]', '[data-tour="quiz-runner-mobile-bar"]'],
        placement: 'left',
      },
      {
        id: 'runner-save-progress',
        title: 'Save Progress & Resume Later',
        body: 'Need to pause halfway? Click Save Progress to store your selected options to your account. Return later from the Pop Quiz calendar or history list and click Resume Draft right where you left off.',
        selectors: [
          '[data-tour="quiz-runner-save"]',
          '[data-tour="quiz-runner-mobile-save"]',
          '[data-tour="quiz-runner-header"]',
        ],
        placement: 'bottom',
      },
      {
        id: 'runner-question-review',
        title: 'Suggest a Review & Official Admin Remarks',
        body: 'Spot an answer-key doubt, outdated Ind AS/SA treatment, or ambiguity on a question? Click Report concern / suggest correction right below the options. Once verified by the admin, an official Admin Remark appears on this question for all students.',
        selectors: ['[data-tour="quiz-runner-review"]', '[data-tour="quiz-runner-question"]'],
        placement: 'top',
      },
      {
        id: 'runner-collapse',
        title: 'Minimize Answered Questions',
        body: 'Collapse individual questions or case-study scenarios—or use Minimize All in the navigator—to keep long integrated case-study papers clean and easy to scan.',
        selectors: ['[data-tour="quiz-runner-collapse"]', '[data-tour="quiz-runner-question"]'],
        placement: 'bottom',
      },
      {
        id: 'runner-submit',
        title: 'Submit for Instant Grading & Reasoning',
        body: 'When finished, click Submit & Check Results to score your attempt, view step-by-step explanations, and filter incorrect, unanswered, or carve-out questions.',
        selectors: ['[data-tour="quiz-runner-submit"]', '[data-tour="quiz-runner-header"]'],
        placement: 'bottom',
      },
    ],
  },

  descriptive: {
    id: 'descriptive',
    pageLabel: 'Descriptive Answer Lab',
    steps: [
      {
        id: 'desc-modes',
        title: 'Four Ways to Pick Descriptive Questions',
        body: 'Browse descriptive questions by Date-Wise Calendar, Chapter / Standard, Random Mix, or switch to Custom Question to paste any past-paper or RTP problem.',
        selectors: ['[data-tour="desc-mode-tabs"]'],
        placement: 'bottom',
      },
      {
        id: 'desc-calendar-select',
        title: 'Filter Statuses & Multi-Select Questions',
        body: 'Use the status filters (Unanswered, Saved Pending AI, Evaluated) and check boxes on sub-parts across dates or chapters to build a focused practice paper.',
        selectors: ['[data-tour="desc-calendar-workspace"]', '[data-tour="desc-mode-tabs"]'],
        placement: 'top',
      },
      {
        id: 'desc-vault',
        title: 'End-to-End Encrypted Private Vault',
        body: 'Open Private Vault anytime to access all your saved typed answers, uploaded PDFs, handwritten page photos, and past AI reports. Everything is encrypted in your browser with your account password.',
        selectors: ['[data-tour="desc-vault-btn"]'],
        placement: 'bottom',
      },
      {
        id: 'desc-open-question',
        title: 'Open Any Question to Enter Exam Studio',
        body: 'Click any question or launch your selected paper to open the Exam Studio—where a live walkthrough will guide you through the answer canvas, drawable tables, CA Calculator, and AI grading.',
        selectors: ['[data-tour="desc-calendar-workspace"]', '[data-tour="desc-header"]'],
        placement: 'top',
      },
      {
        id: 'desc-feedback-page',
        title: 'Share Suggestions on the Feedback Page',
        body: 'Have ideas to improve the Descriptive Lab or AI rubric? Open the Feedback tab in the top navigation bar anytime.',
        selectors: ['[data-tour="nav-feedback"]'],
        placement: 'bottom',
      },
    ],
  },

  descriptive_studio: {
    id: 'descriptive_studio',
    pageLabel: 'Descriptive Exam Studio',
    steps: [
      {
        id: 'studio-modes',
        title: 'Switch Between Canvas, PDF & Handwritten Photos',
        body: 'Choose how to answer this question: write on the structured Canvas sheet, upload a written PDF, or attach photos of your handwritten pages. Previously saved Vault PDFs restore here automatically.',
        selectors: ['[data-tour="desc-studio-modes"]'],
        placement: 'bottom',
      },
      {
        id: 'studio-canvas',
        title: 'Interactive Answer Sheet Canvas',
        body: 'Type working notes, provisions, and structured solutions directly on the answer canvas. Drafts auto-save locally as you write, and you can preview the clean Markdown sent to the AI examiner.',
        selectors: ['[data-tour="desc-studio-canvas"]', '[data-tour="desc-studio-modes"]'],
        placement: 'top',
      },
      {
        id: 'studio-table',
        title: 'Insert & Hand-Draw Accounting Tables',
        body: 'Click Table (Ctrl+T) to insert a custom R×C schedule, or enable Draw Table (Ctrl+Drag) to sketch balance sheets, working notes, and journal tables straight onto your canvas.',
        selectors: ['[data-tour="desc-studio-table"]', '[data-tour="desc-studio-canvas"]'],
        placement: 'bottom',
      },
      {
        id: 'studio-calc',
        title: 'Built-in CA Calculator (PVF/PVAF & Variables)',
        body: 'Click Calculator to open the floating Numpad calculator with PVF/PVAF discounting schedules and Saved Variables. Opening it will walk you through a quick live calculation demo.',
        selectors: ['[data-tour="desc-studio-calc"]'],
        placement: 'bottom',
      },
      {
        id: 'studio-save-vault',
        title: 'Encrypt & Save Privately to Your Vault',
        body: 'Save your typed sheet, PDF, or handwritten photos to your end-to-end encrypted Private Vault anytime—even before running AI grading—so you can review or analyze it later without re-uploading.',
        selectors: ['[data-tour="desc-studio-save"]'],
        placement: 'top',
      },
      {
        id: 'studio-ai-batch',
        title: 'Single AI Analysis & Batch Paper Grading',
        body: 'Click Analyze Answer to evaluate this question with CA Craft AI—or click Batch Paper to evaluate multiple questions together in 1 single AI call using either a combined PDF or question-wise PDFs.',
        selectors: ['[data-tour="desc-studio-ai"]', '[data-tour="desc-studio-batch"]'],
        placement: 'top',
      },
    ],
  },

  descriptive_calculator: {
    id: 'descriptive_calculator',
    pageLabel: 'CA Exam Calculator',
    steps: [
      {
        id: 'calc-live-demo',
        title: 'Live Calculation & Numpad Input',
        body: 'Here is a live sample calculation (125000 * 0.12 = 15,000). Type expressions with your keyboard Numpad or click keys, then press Enter or Evaluate (=) for instant precision up to 4 decimals.',
        selectors: ['[data-tour="calc-display"]', '[data-tour="calc-shell"]'],
        placement: 'left',
      },
      {
        id: 'calc-insert-result',
        title: 'Insert Result Straight Into Your Answer',
        body: 'Click Insert to drop the formatted result directly into your active paragraph or accounting table cell on the answer sheet—no manual retyping or transcription errors.',
        selectors: ['[data-tour="calc-insert-btn"]', '[data-tour="calc-display"]'],
        placement: 'left',
      },
      {
        id: 'calc-save-var',
        title: 'Save a Value as a Named Variable',
        body: 'Click Save Var on any computed figure to give it a short name (like Lease_Int) and unit. Once saved, it appears as a clickable chip you can reuse inside later expressions (e.g., Lease_Int * 3).',
        tip: 'We opened the Save Variable box here with a sample name so you can see how it works—nothing is saved unless you click Save Variable.',
        selectors: [
          '[data-tour="calc-save-prompt"]',
          '[data-tour="calc-save-var-btn"]',
          '[data-tour="calc-shell"]',
        ],
        placement: 'left',
      },
      {
        id: 'calc-formulae',
        title: 'Built-in PVF, PVAF, CVF, FVAF & EAR',
        body: 'Switch to PVF / Formulae to compute discounting factors, annuity factors, effective annual rates, or full multi-year PVF schedules—and insert the entire PVF Schedule Table directly onto your sheet.',
        selectors: [
          '[data-tour="calc-formulae-panel"]',
          '[data-tour="calc-tab-formulae"]',
          '[data-tour="calc-tabs"]',
        ],
        placement: 'left',
      },
      {
        id: 'calc-saved-vars',
        title: 'Manage & Reuse Saved Variables',
        body: 'Open the Saved tab anytime to review every stored working-note figure across sub-parts, insert it into your answer sheet, or click Use in Calc to feed it into your next formula.',
        selectors: ['[data-tour="calc-tab-vars"]', '[data-tour="calc-tabs"]'],
        placement: 'left',
      },
    ],
  },

  descriptive_batch: {
    id: 'descriptive_batch',
    pageLabel: 'Batch AI Evaluation',
    steps: [
      {
        id: 'batch-overview',
        title: 'Two Ways to Batch-Analyze Your Paper',
        body: 'Evaluate multiple descriptive questions in 1 single AI request (saving 5× quota). Choose between uploading one Single Combined PDF or combining separate Question-Wise PDFs & saved Vault answers.',
        selectors: ['[data-tour="batch-mode-tabs"]', '[data-tour="batch-modal"]'],
        placement: 'bottom',
      },
      {
        id: 'batch-combined-pdf',
        title: 'Option 1: Upload One Combined PDF & Split Pages',
        body: 'Wrote the whole test in one scanned PDF? Upload it here and enter the page numbers for each question (like 1-3 or 4, 6-7). We automatically split and save each question’s pages under its own Private Vault entry.',
        selectors: [
          '[data-tour="batch-combined-panel"]',
          '[data-tour="batch-tab-combined"]',
          '[data-tour="batch-modal"]',
        ],
        placement: 'bottom',
      },
      {
        id: 'batch-questionwise-pdf',
        title: 'Option 2: Question-Wise PDFs or Saved Vault Answers',
        body: 'Prefer attaching separate PDFs per question—or already saved some answers in your Private Vault? Click Attach PDF next to any question or select ready Vault entries, and we automatically merge them in your browser into 1 batch PDF.',
        selectors: [
          '[data-tour="batch-questionwise-panel"]',
          '[data-tour="batch-tab-questionwise"]',
          '[data-tour="batch-modal"]',
        ],
        placement: 'bottom',
      },
      {
        id: 'batch-run',
        title: 'Split-Only or Run 1-Call Batch AI Grading',
        body: 'You can either split and save a combined PDF to your Vault without using AI yet, or run 1-call Batch AI Grading to get independent marks and rubric reports synced back to every question.',
        selectors: ['[data-tour="batch-footer-actions"]', '[data-tour="batch-modal"]'],
        placement: 'top',
      },
    ],
  },
};

/**
 * Expands a target element's rect by `padding` while keeping it inside the viewport.
 */
export function padSpotlightRect(
  rect: RectBox,
  viewport: ViewportSize,
  padding = 8,
): RectBox {
  const left = Math.max(4, rect.left - padding);
  const top = Math.max(4, rect.top - padding);
  const right = Math.min(viewport.width - 4, rect.left + rect.width + padding);
  const bottom = Math.min(viewport.height - 4, rect.top + rect.height + padding);
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/**
 * Computes a collision-free, viewport-clamped popover coordinate next to `targetRect`,
 * or centers the popover cleanly when `targetRect` is null.
 */
export function computePopoverPosition(
  targetRect: RectBox | null,
  viewport: ViewportSize,
  popover: PopoverSize,
  preferred: PopoverPlacement = 'bottom',
  margin = 16,
  gap = 14,
): ComputedPopoverPosition {
  const safeWidth = Math.min(popover.width, Math.max(240, viewport.width - margin * 2));
  const safeHeight = Math.min(popover.height, Math.max(180, viewport.height - margin * 2));

  const clampX = (x: number) =>
    Math.round(Math.max(margin, Math.min(x, viewport.width - safeWidth - margin)));
  const clampY = (y: number) =>
    Math.round(Math.max(margin, Math.min(y, viewport.height - safeHeight - margin)));

  if (!targetRect || preferred === 'center') {
    return {
      left: clampX((viewport.width - safeWidth) / 2),
      top: clampY((viewport.height - safeHeight) / 2),
      placement: 'center',
    };
  }

  const spaceBottom = viewport.height - (targetRect.top + targetRect.height) - margin;
  const spaceTop = targetRect.top - margin;
  const spaceRight = viewport.width - (targetRect.left + targetRect.width) - margin;
  const spaceLeft = targetRect.left - margin;

  const fits: Record<Exclude<PopoverPlacement, 'center'>, boolean> = {
    bottom: spaceBottom >= safeHeight + gap,
    top: spaceTop >= safeHeight + gap,
    right: spaceRight >= safeWidth + gap && viewport.width >= 768,
    left: spaceLeft >= safeWidth + gap && viewport.width >= 768,
  };

  const order: Array<Exclude<PopoverPlacement, 'center'>> = [
    preferred,
    'bottom',
    'top',
    'right',
    'left',
  ].filter((p, idx, arr) => arr.indexOf(p) === idx) as Array<
    Exclude<PopoverPlacement, 'center'>
  >;

  const chosen = order.find((p) => fits[p]);

  if (!chosen) {
    // Prefer whichever vertical side has more room so the tooltip never covers the spotlighted target completely
    if (spaceBottom >= spaceTop) {
      return {
        left: clampX(targetRect.left + targetRect.width / 2 - safeWidth / 2),
        top: clampY(targetRect.top + targetRect.height + gap),
        placement: 'bottom',
      };
    }
    return {
      left: clampX(targetRect.left + targetRect.width / 2 - safeWidth / 2),
      top: clampY(targetRect.top - safeHeight - gap),
      placement: 'top',
    };
  }

  if (chosen === 'bottom') {
    return {
      left: clampX(targetRect.left + targetRect.width / 2 - safeWidth / 2),
      top: clampY(targetRect.top + targetRect.height + gap),
      placement: 'bottom',
    };
  }
  if (chosen === 'top') {
    return {
      left: clampX(targetRect.left + targetRect.width / 2 - safeWidth / 2),
      top: clampY(targetRect.top - safeHeight - gap),
      placement: 'top',
    };
  }
  if (chosen === 'right') {
    return {
      left: clampX(targetRect.left + targetRect.width + gap),
      top: clampY(targetRect.top + targetRect.height / 2 - safeHeight / 2),
      placement: 'right',
    };
  }
  return {
    left: clampX(targetRect.left - safeWidth - gap),
    top: clampY(targetRect.top + targetRect.height / 2 - safeHeight / 2),
    placement: 'left',
  };
}

export function buildTourStorageKey(uid: string | null | undefined): string {
  const safeUid = (uid || 'guest').trim() || 'guest';
  return `${TOUR_STORAGE_PREFIX}${safeUid}`;
}

export function readCompletedTourPages(
  storage: StorageLike | null | undefined,
  uid: string | null | undefined,
): Set<TourPageId> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(buildTourStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const validIds = new Set<TourPageId>(Object.keys(TOUR_DEFINITIONS) as TourPageId[]);
    const result = new Set<TourPageId>();
    for (const item of parsed) {
      if (typeof item === 'string' && validIds.has(item as TourPageId)) {
        result.add(item as TourPageId);
      }
    }
    return result;
  } catch {
    return new Set();
  }
}

export function markTourPageCompleted(
  storage: StorageLike | null | undefined,
  uid: string | null | undefined,
  pageId: TourPageId,
): Set<TourPageId> {
  const next = readCompletedTourPages(storage, uid);
  next.add(pageId);
  if (storage) {
    try {
      storage.setItem(buildTourStorageKey(uid), JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage quota or private browsing errors cleanly
    }
  }
  return next;
}

export function resetCompletedTourPages(
  storage: StorageLike | null | undefined,
  uid: string | null | undefined,
): void {
  if (!storage) return;
  try {
    if (storage.removeItem) {
      storage.removeItem(buildTourStorageKey(uid));
    } else {
      storage.setItem(buildTourStorageKey(uid), '[]');
    }
  } catch {
    // Ignore storage errors cleanly
  }
}
