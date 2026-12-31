import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOUR_DEFINITIONS,
  TOUR_STORAGE_PREFIX,
  computePopoverPosition,
  markTourPageCompleted,
  padSpotlightRect,
  readCompletedTourPages,
  resetCompletedTourPages,
  resolveActiveTourContext,
  type StorageLike,
  type TourPageId,
} from './guidedTour.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('all 9 context-aware tours are concise and only teach loaded screen controls', () => {
  const pages: TourPageId[] = [
    'library',
    'library_viewer',
    'doubts',
    'quiz',
    'quiz_runner',
    'descriptive',
    'descriptive_studio',
    'descriptive_calculator',
    'descriptive_batch',
  ];

  for (const pageId of pages) {
    const config = TOUR_DEFINITIONS[pageId];
    assert.ok(config, `Missing config for ${pageId}`);
    assert.ok(
      config.steps.length >= 4 && config.steps.length <= 8,
      `${pageId} should have 4-8 steps, found ${config.steps.length}`,
    );
    for (const step of config.steps) {
      assert.ok(step.title.trim().length > 0);
      assert.ok(step.body.trim().length > 10);
      assert.ok(step.selectors.length > 0);
    }
  }

  const allText = (pageId: TourPageId) =>
    TOUR_DEFINITIONS[pageId].steps
      .map((s) => `${s.title} ${s.body} ${s.tip || ''}`.toLowerCase())
      .join(' ');

  // Library dashboard vs Artifact Viewer separation
  const libText = allText('library');
  assert.match(libText, /preview/);
  assert.match(libText, /multiple/);
  assert.match(libText, /background/);
  assert.match(libText, /queue/);
  assert.match(libText, /suggest/);
  assert.match(libText, /feedback/);
  assert.doesNotMatch(libText, /left and right arrow/);

  const viewerText = allText('library_viewer');
  assert.match(viewerText, /left/);
  assert.match(viewerText, /right/);
  assert.match(viewerText, /sidebar/);

  // Doubts mandatory topics
  const doubtsText = allText('doubts');
  assert.match(doubtsText, /ask a doubt/);
  assert.match(doubtsText, /open/);
  assert.match(doubtsText, /verified/);
  assert.match(doubtsText, /resolved/);
  assert.match(doubtsText, /feedback/);

  // Pop Quiz dashboard vs Active Quiz Runner separation
  const quizText = allText('quiz');
  assert.match(quizText, /calendar/);
  assert.match(quizText, /chapter/);
  assert.match(quizText, /random/);
  assert.match(quizText, /admin review/);
  assert.match(quizText, /feedback/);
  assert.doesNotMatch(quizText, /click save progress/);

  const runnerText = allText('quiz_runner');
  assert.match(runnerText, /save progress/);
  assert.match(runnerText, /resume/);
  assert.match(runnerText, /suggest correction/);
  assert.match(runnerText, /admin remark/);
  assert.match(runnerText, /submit/);

  // Descriptive dashboard vs Studio vs Calculator vs Batch Modal separation
  const descDashText = allText('descriptive');
  assert.match(descDashText, /calendar/);
  assert.match(descDashText, /vault/);
  assert.match(descDashText, /multi-select/);
  assert.match(descDashText, /feedback/);
  assert.doesNotMatch(descDashText, /ctrl\+t/);
  assert.doesNotMatch(descDashText, /single combined pdf/);

  const studioText = allText('descriptive_studio');
  assert.match(studioText, /canvas/);
  assert.match(studioText, /pdf/);
  assert.match(studioText, /photo/);
  assert.match(studioText, /table/);
  assert.match(studioText, /calculator/);
  assert.match(studioText, /vault/);
  assert.match(studioText, /batch/);

  const calcText = allText('descriptive_calculator');
  assert.match(calcText, /125000/);
  assert.match(calcText, /save var/);
  assert.match(calcText, /pvf/);
  assert.match(calcText, /insert/);

  const batchText = allText('descriptive_batch');
  assert.match(batchText, /combined pdf/);
  assert.match(batchText, /question-wise/);
  assert.match(batchText, /vault/);
});

test('resolveActiveTourContext prioritizes most specific open surface', () => {
  const base = {
    activeSection: 'library' as const,
    hasVisibleViewerWindow: false,
    quizRunnerActive: false,
    descriptiveInStudio: false,
    descriptiveCalcOpen: false,
    descriptiveBatchOpen: false,
  };

  assert.equal(resolveActiveTourContext(base), 'library');
  assert.equal(
    resolveActiveTourContext({ ...base, hasVisibleViewerWindow: true }),
    'library_viewer',
  );
  assert.equal(resolveActiveTourContext({ ...base, activeSection: 'doubts' }), 'doubts');
  assert.equal(resolveActiveTourContext({ ...base, activeSection: 'quiz' }), 'quiz');
  assert.equal(
    resolveActiveTourContext({ ...base, activeSection: 'quiz', quizRunnerActive: true }),
    'quiz_runner',
  );
  assert.equal(resolveActiveTourContext({ ...base, activeSection: 'descriptive' }), 'descriptive');
  assert.equal(
    resolveActiveTourContext({
      ...base,
      activeSection: 'descriptive',
      descriptiveInStudio: true,
    }),
    'descriptive_studio',
  );
  assert.equal(
    resolveActiveTourContext({
      ...base,
      activeSection: 'descriptive',
      descriptiveInStudio: true,
      descriptiveCalcOpen: true,
    }),
    'descriptive_calculator',
  );
  assert.equal(
    resolveActiveTourContext({
      ...base,
      activeSection: 'descriptive',
      descriptiveInStudio: true,
      descriptiveCalcOpen: true,
      descriptiveBatchOpen: true,
    }),
    'descriptive_batch',
  );
  assert.equal(resolveActiveTourContext({ ...base, activeSection: 'feedback' }), null);
});

test('computePopoverPosition flips cleanly and clamps within desktop and mobile viewports', () => {
  const viewport = { width: 1440, height: 900 };
  const popover = { width: 360, height: 220 };

  const nearBottom = computePopoverPosition(
    { top: 820, left: 600, width: 200, height: 48 },
    viewport,
    popover,
    'bottom',
  );
  assert.equal(nearBottom.placement, 'top');
  assert.ok(nearBottom.top >= 16);
  assert.ok(nearBottom.top + popover.height <= viewport.height - 16);

  const nearRight = computePopoverPosition(
    { top: 100, left: 1320, width: 100, height: 40 },
    viewport,
    popover,
    'bottom',
  );
  assert.ok(nearRight.left + popover.width <= viewport.width - 16);

  const centered = computePopoverPosition(null, viewport, popover, 'bottom');
  assert.equal(centered.placement, 'center');
  assert.equal(centered.left, Math.round((1440 - 360) / 2));

  const mobilePos = computePopoverPosition(
    { top: 80, left: 16, width: 340, height: 48 },
    { width: 375, height: 812 },
    { width: 360, height: 240 },
    'right',
  );
  assert.ok(mobilePos.left >= 16);
  assert.ok(mobilePos.top >= 16);
});

test('padSpotlightRect expands target safely within viewport bounds', () => {
  const padded = padSpotlightRect(
    { top: 2, left: 2, width: 100, height: 40 },
    { width: 375, height: 812 },
    8,
  );
  assert.equal(padded.left, 4);
  assert.equal(padded.top, 4);
  assert.ok(padded.width > 100);
  assert.ok(padded.height > 40);
});

test('per-user tour completion persistence isolates users and handles corrupt storage', () => {
  const storage = createMemoryStorage();
  assert.equal(readCompletedTourPages(storage, 'user-a').size, 0);

  markTourPageCompleted(storage, 'user-a', 'library');
  markTourPageCompleted(storage, 'user-a', 'library_viewer');
  markTourPageCompleted(storage, 'user-a', 'descriptive_calculator');

  assert.equal(readCompletedTourPages(storage, 'user-a').has('library'), true);
  assert.equal(readCompletedTourPages(storage, 'user-a').has('library_viewer'), true);
  assert.equal(readCompletedTourPages(storage, 'user-a').has('descriptive_calculator'), true);
  assert.equal(readCompletedTourPages(storage, 'user-b').size, 0);

  resetCompletedTourPages(storage, 'user-a');
  assert.equal(readCompletedTourPages(storage, 'user-a').size, 0);

  // Corrupt JSON does not throw
  storage.setItem(`${TOUR_STORAGE_PREFIX}user-c`, '{bad json');
  assert.equal(readCompletedTourPages(storage, 'user-c').size, 0);
});
