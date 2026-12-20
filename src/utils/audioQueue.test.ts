import test from 'node:test';
import assert from 'node:assert/strict';
import type { RevisionArtifact } from '../types/archive';
import {
  advanceAudioQueue,
  clearAudioQueue,
  createInitialAudioQueueState,
  DEFAULT_AUDIO_PLAYBACK_SPEED,
  enqueueAudioTrack,
  playAudioNow,
  removeFromAudioQueue,
  reorderAudioQueue,
  selectAudioQueueIndex,
} from './audioQueue';

function makeAudio(id: string, title: string): RevisionArtifact {
  return {
    id,
    subjectId: 'fr',
    title,
    rawFileName: `${id}.mp3`,
    category: 'audio',
    mimeType: 'audio/mpeg',
    chapterKey: 'indas-115',
    chapterNumber: 1,
    chapterTitle: 'Ind AS 115',
    standards: ['Ind AS 115'],
    folderBreadcrumb: ['FR', 'Audio Overviews'],
    sizeBytes: 1024000,
    drivePreviewUrl: null,
    source: 'demo',
  };
}

test('default playback speed is 1.5x and initial queue is empty', () => {
  const initial = createInitialAudioQueueState();
  assert.equal(DEFAULT_AUDIO_PLAYBACK_SPEED, 1.5);
  assert.equal(initial.speed, 1.5);
  assert.equal(initial.items.length, 0);
  assert.equal(initial.currentIndex, -1);
});

test('enqueueAudioTrack adds unique tracks and activates first track automatically', () => {
  const a1 = { artifact: makeAudio('a1', 'Audio 1'), chapterTitle: 'Ch 1' };
  const a2 = { artifact: makeAudio('a2', 'Audio 2'), chapterTitle: 'Ch 2' };

  let s = createInitialAudioQueueState();
  const r1 = enqueueAudioTrack(s, a1);
  assert.equal(r1.added, true);
  assert.equal(r1.state.currentIndex, 0);

  const dup = enqueueAudioTrack(r1.state, a1);
  assert.equal(dup.added, false);
  assert.equal(dup.state.items.length, 1);

  const r2 = enqueueAudioTrack(r1.state, a2);
  assert.equal(r2.added, true);
  assert.equal(r2.state.items.length, 2);
  assert.equal(r2.state.currentIndex, 0); // Does not interrupt current track
});

test('playAudioNow plays immediately and advances/rewinds/reorders/removes cleanly', () => {
  const a1 = { artifact: makeAudio('a1', 'Audio 1'), chapterTitle: 'Ch 1' };
  const a2 = { artifact: makeAudio('a2', 'Audio 2'), chapterTitle: 'Ch 2' };
  const a3 = { artifact: makeAudio('a3', 'Audio 3'), chapterTitle: 'Ch 3' };

  let s = createInitialAudioQueueState();
  s = playAudioNow(s, a1);
  s = enqueueAudioTrack(s, a2).state;
  s = playAudioNow(s, a3); // Inserts after a1 -> [a1, a3, a2], active = 1 (a3)
  assert.deepEqual(
    s.items.map((i) => i.artifact.id),
    ['a1', 'a3', 'a2'],
  );
  assert.equal(s.currentIndex, 1);

  // Reorder active track a3 from index 1 to index 0
  s = reorderAudioQueue(s, 1, 0);
  assert.deepEqual(
    s.items.map((i) => i.artifact.id),
    ['a3', 'a1', 'a2'],
  );
  assert.equal(s.currentIndex, 0);

  // Advance next
  const adv = advanceAudioQueue(s, 'next');
  assert.equal(adv.changed, true);
  assert.equal(adv.state.currentIndex, 1);

  // Jump directly and remove previous item
  s = selectAudioQueueIndex(adv.state, 2);
  s = removeFromAudioQueue(s, 'a3');
  assert.deepEqual(
    s.items.map((i) => i.artifact.id),
    ['a1', 'a2'],
  );
  assert.equal(s.currentIndex, 1); // Still pointing at a2

  // Clear queue preserves speed preference
  const cleared = clearAudioQueue({ ...s, speed: 1.75 });
  assert.equal(cleared.items.length, 0);
  assert.equal(cleared.currentIndex, -1);
  assert.equal(cleared.speed, 1.75);
});
