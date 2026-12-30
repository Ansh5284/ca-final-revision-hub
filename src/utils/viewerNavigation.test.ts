import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RevisionArtifact } from '../types/archive';
import { getAdjacentArtifact } from './viewerNavigation.ts';

function makeArtifact(overrides: Partial<RevisionArtifact>): RevisionArtifact {
  return {
    id: overrides.id || 'a-1',
    subjectId: 'fr',
    title: overrides.title || 'Sample Artifact',
    rawFileName: overrides.rawFileName || 'Sample.pdf',
    category: overrides.category || 'module',
    mimeType: overrides.mimeType || 'application/pdf',
    chapterKey: 'ch-1',
    chapterNumber: 1,
    chapterTitle: 'Chapter 1',
    standards: overrides.standards || ['Ind AS 115'],
    folderBreadcrumb: ['Modules'],
    sizeBytes: 1024,
    drivePreviewUrl: overrides.drivePreviewUrl ?? null,
    externalRedirectUrl: overrides.externalRedirectUrl ?? null,
    source: overrides.source || 'demo',
    demoContent: overrides.demoContent,
  };
}

test('getAdjacentArtifact cycles visual artifacts cleanly and skips audio and unhostable modules by default', () => {
  const mod = makeArtifact({
    id: 'mod-1',
    category: 'module',
    externalRedirectUrl: 'https://www.icai.org/post/sm-final-p1-may2027',
  });
  const notes = makeArtifact({
    id: 'notes-1',
    category: 'module',
    drivePreviewUrl: 'https://drive.google.com/file/d/notes-1/preview',
    externalRedirectUrl: null,
  });
  const audio = makeArtifact({ id: 'aud-1', category: 'audio', mimeType: 'audio/mpeg' });
  const slides = makeArtifact({ id: 'sld-1', category: 'slides' });
  const info = makeArtifact({ id: 'inf-1', category: 'infographic' });
  const list = [mod, notes, audio, slides, info];

  assert.equal(getAdjacentArtifact(list, 'sld-1', 'next')?.id, 'inf-1');
  assert.equal(getAdjacentArtifact(list, 'inf-1', 'next')?.id, 'notes-1');
  assert.equal(getAdjacentArtifact(list, 'notes-1', 'next')?.id, 'sld-1');
  assert.equal(getAdjacentArtifact(list, 'sld-1', 'prev')?.id, 'notes-1');
  assert.equal(
    getAdjacentArtifact(list, 'sld-1', 'prev', { skipAudio: false, skipExternalModules: false })?.id,
    'aud-1',
  );
  assert.equal(getAdjacentArtifact(list, 'inf-1', 'next', { wrap: false }), null);
});
