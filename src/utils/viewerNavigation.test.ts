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
    source: overrides.source || 'demo',
    demoContent: overrides.demoContent,
  };
}

test('getAdjacentArtifact cycles visual artifacts cleanly and skips audio by default', () => {
  const mod = makeArtifact({ id: 'mod-1', category: 'module' });
  const audio = makeArtifact({ id: 'aud-1', category: 'audio', mimeType: 'audio/mpeg' });
  const slides = makeArtifact({ id: 'sld-1', category: 'slides' });
  const list = [mod, audio, slides];

  assert.equal(getAdjacentArtifact(list, 'mod-1', 'next')?.id, 'sld-1');
  assert.equal(getAdjacentArtifact(list, 'sld-1', 'next')?.id, 'mod-1');
  assert.equal(getAdjacentArtifact(list, 'mod-1', 'prev')?.id, 'sld-1');
  assert.equal(getAdjacentArtifact(list, 'mod-1', 'next', { skipAudio: false })?.id, 'aud-1');
  assert.equal(getAdjacentArtifact(list, 'sld-1', 'next', { wrap: false }), null);
});
