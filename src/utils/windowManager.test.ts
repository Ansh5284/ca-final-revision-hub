import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  bringWindowToFront,
  buildStandaloneViewerUrl,
  clampWindowRect,
  openOrFocusWindow,
  parseStandaloneViewerParams,
  tileOpenWindows,
} from './windowManager';
import type { ChapterGroup, RevisionArtifact } from '../types/archive';

function makeFixtureArtifact(id: string, title: string): RevisionArtifact {
  return {
    id,
    subjectId: 'fr',
    title,
    rawFileName: `${title}.pdf`,
    category: 'module',
    mimeType: 'application/pdf',
    chapterKey: 'std-ind-as-103',
    chapterNumber: null,
    chapterTitle: 'Ind AS 103 Business Combinations',
    standards: ['Ind AS 103'],
    folderBreadcrumb: ['1. Modules'],
    sizeBytes: 1024 * 1024,
    drivePreviewUrl: null,
    source: 'demo',
  };
}

function makeFixtureChapter(artifacts: RevisionArtifact[]): ChapterGroup {
  return {
    chapterKey: 'std-ind-as-103',
    chapterNumber: null,
    title: 'Ind AS 103 Business Combinations',
    subjectId: 'fr',
    sectionKind: 'chapter',
    partLabel: null,
    standards: ['Ind AS 103'],
    modules: artifacts,
    slides: [],
    infographics: [],
    audioOverviews: [],
    videoOverviews: [],
    practiceQa: [],
    revisionVisuals: [],
    otherFiles: [],
    allArtifacts: artifacts,
  };
}

test('openOrFocusWindow opens multiple distinct files cascaded and focuses existing file without duplicating', () => {
  const a1 = makeFixtureArtifact('f1', 'Ind AS 103 Module');
  const a2 = makeFixtureArtifact('f2', 'Ind AS 103 Video Overview');
  const ch = makeFixtureChapter([a1, a2]);
  const vp = { width: 1440, height: 900 };

  const afterOne = openOrFocusWindow([], a1, ch, vp);
  assert.equal(afterOne.length, 1);

  const afterTwo = openOrFocusWindow(afterOne, a2, ch, vp);
  assert.equal(afterTwo.length, 2);
  assert.ok(afterTwo[1].zIndex > afterTwo[0].zIndex);
  assert.notEqual(afterTwo[1].x, afterTwo[0].x);

  // Re-opening f1 focuses it on top without adding a 3rd window
  const afterRefocus = openOrFocusWindow(afterTwo, a1, ch, vp);
  assert.equal(afterRefocus.length, 2);
  const w1 = afterRefocus.find((w) => w.artifact.id === 'f1')!;
  const w2 = afterRefocus.find((w) => w.artifact.id === 'f2')!;
  assert.ok(w1.zIndex > w2.zIndex);

  const focusedBack = bringWindowToFront(afterRefocus, w2.windowId);
  const w2After = focusedBack.find((w) => w.windowId === w2.windowId)!;
  assert.ok(w2After.zIndex > w1.zIndex);
});

test('clampWindowRect enforces minimum size and keeps windows inside viewport bounds', () => {
  const clamped = clampWindowRect(
    { x: -400, y: -50, width: 120, height: 100 },
    { width: 1440, height: 900 },
  );
  assert.equal(clamped.width, MIN_WINDOW_WIDTH);
  assert.equal(clamped.height, MIN_WINDOW_HEIGHT);
  assert.ok(clamped.x >= 8);
  assert.ok(clamped.y >= 8);
});

test('tileOpenWindows arranges two windows side-by-side without horizontal overlap', () => {
  const a1 = makeFixtureArtifact('f1', 'File One');
  const a2 = makeFixtureArtifact('f2', 'File Two');
  const ch = makeFixtureChapter([a1, a2]);
  const vp = { width: 1440, height: 900 };

  const opened = openOrFocusWindow(openOrFocusWindow([], a1, ch, vp), a2, ch, vp);
  const tiled = tileOpenWindows(opened, vp);

  assert.equal(tiled.length, 2);
  assert.ok(tiled[0].x + tiled[0].width <= tiled[1].x);
  assert.equal(tiled[0].y, tiled[1].y);
  assert.equal(tiled[0].isMaximized, false);
});

test('buildStandaloneViewerUrl and parseStandaloneViewerParams round-trip cleanly without Drive download URLs', () => {
  const art = makeFixtureArtifact('drive-file-xyz', 'Ind AS 103 Acquisition Method');
  const ch = makeFixtureChapter([art]);
  const urlStr = buildStandaloneViewerUrl(art, ch, 'https://ansh5284.github.io/cafinalrevisionpage/');

  assert.ok(!urlStr.includes('export=download'));
  const parsed = parseStandaloneViewerParams(new URL(urlStr).search);
  assert.deepEqual(parsed, {
    fileId: 'drive-file-xyz',
    subjectId: 'fr',
    chapterKey: 'std-ind-as-103',
    title: 'Ind AS 103 Acquisition Method',
    category: 'module',
    source: 'demo',
  });
});
