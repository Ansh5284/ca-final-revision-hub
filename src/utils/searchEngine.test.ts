import test from 'node:test';
import assert from 'node:assert/strict';
import { searchArchives } from './searchEngine';
import { SUBJECT_MAP } from '../config/driveConfig';
import type { ChapterGroup, RevisionArtifact, SubjectArchive } from '../types/archive';

function makeArtifact(overrides: Partial<RevisionArtifact>): RevisionArtifact {
  return {
    id: 'art-1',
    subjectId: 'fr',
    title: 'Sample File',
    rawFileName: 'Sample File.pdf',
    category: 'module',
    mimeType: 'application/pdf',
    chapterKey: 'ch-1',
    chapterNumber: 1,
    chapterTitle: 'Revenue from Contracts with Customers',
    standards: ['Ind AS 115'],
    folderBreadcrumb: ['1. Modules'],
    sizeBytes: null,
    drivePreviewUrl: null,
    source: 'demo',
    ...overrides,
  };
}

function buildTestArchives(): SubjectArchive[] {
  const mod = makeArtifact({
    id: 'fr-mod-1',
    title: 'Ind AS 115 Comprehensive Study Module',
    rawFileName: 'Ind AS 115 Comprehensive Study Module.pdf',
    category: 'module',
  });
  const slide = makeArtifact({
    id: 'fr-slide-1',
    title: 'Five-Step Revenue Revision Slides',
    rawFileName: 'Five-Step Revenue Revision Slides.pdf',
    category: 'slides',
  });
  const chart = makeArtifact({
    id: 'fr-chart-1',
    title: 'Variable Consideration Decision Chart',
    rawFileName: 'Variable Consideration Decision Chart.png',
    category: 'infographic',
  });
  const audio = makeArtifact({
    id: 'fr-audio-1',
    title: 'Ind AS 115 Audio Overview',
    rawFileName: 'Ind AS 115 Audio Overview.m4a',
    category: 'audio',
    mimeType: 'audio/mp4',
  });
  const video = makeArtifact({
    id: 'fr-video-1',
    title: 'Ind AS 115 Video Overview',
    rawFileName: 'Ind AS 115 Video Overview.mp4',
    category: 'video',
    mimeType: 'video/mp4',
  });

  const ch1: ChapterGroup = {
    chapterKey: 'std-ind-as-115',
    chapterNumber: null,
    title: 'Ind AS 115 — Revenue from Contracts with Customers',
    subjectId: 'fr',
    sectionKind: 'chapter',
    partLabel: null,
    standards: ['Ind AS 115'],
    modules: [mod],
    slides: [slide],
    infographics: [chart],
    audioOverviews: [audio],
    videoOverviews: [video],
    practiceQa: [],
    revisionVisuals: [slide, chart],
    otherFiles: [],
    allArtifacts: [mod, slide, chart, audio, video],
  };

  const auditMod = makeArtifact({
    id: 'aud-mod-1',
    subjectId: 'audit',
    title: 'SA 315 Risk Assessment Module',
    rawFileName: 'SA 315 Risk Assessment Module.pdf',
    chapterKey: 'ch-4',
    chapterNumber: 4,
    chapterTitle: 'Risk Assessment and Internal Control',
    standards: ['SA 315'],
  });

  const audCh: ChapterGroup = {
    chapterKey: 'ch-4',
    chapterNumber: 4,
    title: 'Risk Assessment and Internal Control',
    subjectId: 'audit',
    sectionKind: 'chapter',
    partLabel: null,
    standards: ['SA 315'],
    modules: [auditMod],
    slides: [],
    infographics: [],
    audioOverviews: [],
    videoOverviews: [],
    practiceQa: [],
    revisionVisuals: [],
    otherFiles: [],
    allArtifacts: [auditMod],
  };

  return [
    {
      meta: SUBJECT_MAP.fr,
      folderId: null,
      chapters: [ch1],
      quizFiles: [],
      descriptiveFiles: [],
      totalArtifacts: 5,
      readiness: 'complete',
      source: 'demo',
      lastSyncedAt: null,
    },
    {
      meta: SUBJECT_MAP.audit,
      folderId: null,
      chapters: [audCh],
      quizFiles: [],
      descriptiveFiles: [],
      totalArtifacts: 1,
      readiness: 'complete',
      source: 'demo',
      lastSyncedAt: null,
    },
  ];
}

test('searching by a specific file name returns that file AND all sibling files in the same chapter', () => {
  const archives = buildTestArchives();
  const results = searchArchives(archives, 'Variable Consideration Decision Chart', {
    subjectFilter: 'fr',
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].matchedArtifacts.length, 1);
  assert.equal(results[0].matchedArtifacts[0].id, 'fr-chart-1');

  // Sibling module, slides, audio, and video from the same chapter MUST be included
  assert.equal(results[0].relatedChapterArtifacts.length, 4);
  const relatedIds = results[0].relatedChapterArtifacts.map((a) => a.id).sort();
  assert.deepEqual(relatedIds, ['fr-audio-1', 'fr-mod-1', 'fr-slide-1', 'fr-video-1']);
});

test('searching by standard name (Ind AS 115) matches chapter and surfaces all chapter files', () => {
  const archives = buildTestArchives();
  const results = searchArchives(archives, 'Ind AS 115', { subjectFilter: 'fr' });

  assert.equal(results.length, 1);
  assert.ok(results[0].matchReasons.some((r) => r.includes('Ind AS 115')));
  assert.equal(
    results[0].matchedArtifacts.length + results[0].relatedChapterArtifacts.length,
    5,
  );
});

test('subject-exclusive search isolates hits strictly to the chosen subject and supports audio/video filters', () => {
  const archives = buildTestArchives();
  // SA 315 must NOT leak into Financial Reporting search
  assert.equal(searchArchives(archives, 'SA 315', { subjectFilter: 'fr' }).length, 0);
  // SA 315 MUST match when searching inside Audit
  assert.equal(searchArchives(archives, 'SA 315', { subjectFilter: 'audit' }).length, 1);

  const audioOnly = searchArchives(archives, 'Ind AS 115', {
    subjectFilter: 'fr',
    artifactFilter: 'audio',
  });
  assert.equal(audioOnly.length, 1);
  assert.equal(audioOnly[0].matchedArtifacts.length, 1);
  assert.equal(audioOnly[0].matchedArtifacts[0].category, 'audio');

  const videoOnly = searchArchives(archives, 'Ind AS 115', {
    subjectFilter: 'fr',
    artifactFilter: 'video',
  });
  assert.equal(videoOnly.length, 1);
  assert.equal(videoOnly[0].matchedArtifacts.length, 1);
  assert.equal(videoOnly[0].matchedArtifacts[0].category, 'video');
});
