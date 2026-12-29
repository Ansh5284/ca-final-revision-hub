import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveAudioFetchSpec,
  computeAudioMemoryWindow,
  findEvictableAudioIds,
  isHarmlessAudioPlayError,
  isInvalidAudioContentType,
  resolveAudioBlobMimeType,
} from './audioBufferWindow';

test('computeAudioMemoryWindow keeps 0..4 (5 files) at start of queue and preloads +1..+4 in order', () => {
  const ids = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'];
  const win = computeAudioMemoryWindow(ids, 0);

  assert.equal(win.activeId, 't0');
  assert.deepEqual([...win.retainIds], ['t0', 't1', 't2', 't3', 't4']);
  assert.deepEqual(win.preloadIds, ['t1', 't2', 't3', 't4']);
});

test('computeAudioMemoryWindow retains previous track (-1) for one more track and evicts it after the second track', () => {
  const ids = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'];

  // Track 0 completes -> now playing Track 1 (index 1): Track 0 (-1) MUST stay in RAM alongside +1..+4
  const atTrack1 = computeAudioMemoryWindow(ids, 1);
  assert.equal(atTrack1.activeId, 't1');
  assert.equal(atTrack1.retainIds.has('t0'), true);
  assert.deepEqual([...atTrack1.retainIds], ['t0', 't1', 't2', 't3', 't4', 't5']);
  assert.deepEqual(atTrack1.preloadIds, ['t2', 't3', 't4', 't5']);

  // Nothing from t0..t4 should be evicted while on Track 1
  assert.deepEqual(findEvictableAudioIds(['t0', 't1', 't2', 't3', 't4'], atTrack1.retainIds), []);

  // Track 1 completes -> now playing Track 2 (index 2): Track 0 (-2) MUST be evicted from RAM
  const atTrack2 = computeAudioMemoryWindow(ids, 2);
  assert.equal(atTrack2.activeId, 't2');
  assert.equal(atTrack2.retainIds.has('t0'), false);
  assert.equal(atTrack2.retainIds.has('t1'), true);
  assert.deepEqual([...atTrack2.retainIds], ['t1', 't2', 't3', 't4', 't5', 't6']);
  assert.deepEqual(atTrack2.preloadIds, ['t3', 't4', 't5', 't6']);

  const evicted = findEvictableAudioIds(
    ['t0', 't1', 't2', 't3', 't4', 't5'],
    atTrack2.retainIds,
  );
  assert.deepEqual(evicted, ['t0']);
});

test('computeAudioMemoryWindow handles empty queue and queue clearing cleanly', () => {
  const emptyWin = computeAudioMemoryWindow([], -1);
  assert.equal(emptyWin.activeId, null);
  assert.equal(emptyWin.retainIds.size, 0);
  assert.deepEqual(emptyWin.preloadIds, []);

  assert.deepEqual(findEvictableAudioIds(['t0', 't1'], emptyWin.retainIds), ['t0', 't1']);
});

test('isHarmlessAudioPlayError identifies AbortError and NotAllowedError without masking real errors', () => {
  assert.equal(isHarmlessAudioPlayError({ name: 'AbortError' }), true);
  assert.equal(isHarmlessAudioPlayError({ name: 'NotAllowedError' }), true);
  assert.equal(isHarmlessAudioPlayError({ name: 'NotSupportedError' }), false);
  assert.equal(isHarmlessAudioPlayError(new Error('network failure')), false);
});

test('isInvalidAudioContentType and resolveAudioBlobMimeType detect HTML error pages and resolve audio types', () => {
  assert.equal(isInvalidAudioContentType('text/html; charset=utf-8'), true);
  assert.equal(isInvalidAudioContentType('application/json'), true);
  assert.equal(isInvalidAudioContentType('audio/mp4'), false);

  assert.equal(resolveAudioBlobMimeType('audio/mpeg', 'audio/mp4', 'ch1.m4a'), 'audio/mpeg');
  assert.equal(
    resolveAudioBlobMimeType('application/octet-stream', 'audio/mp4', 'ch1.m4a'),
    'audio/mp4',
  );
  assert.equal(resolveAudioBlobMimeType('', '', 'ind_as_115_overview.wav'), 'audio/wav');
});

test('buildDriveAudioFetchSpec prefers OAuth token and falls back to public API key', () => {
  const oauth = buildDriveAudioFetchSpec('file123', 'tok_abc', 'key_xyz');
  assert.ok(oauth);
  assert.equal(oauth.url, 'https://www.googleapis.com/drive/v3/files/file123?alt=media');
  assert.equal(oauth.headers.Authorization, 'Bearer tok_abc');

  const pub = buildDriveAudioFetchSpec('file123', null, 'key_xyz');
  assert.ok(pub);
  assert.equal(
    pub.url,
    'https://www.googleapis.com/drive/v3/files/file123?alt=media&key=key_xyz',
  );
  assert.deepEqual(pub.headers, {});

  assert.equal(buildDriveAudioFetchSpec('file123', null, ''), null);
});
