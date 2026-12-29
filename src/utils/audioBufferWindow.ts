export const AUDIO_BUFFER_KEEP_PREVIOUS = 1;
export const AUDIO_BUFFER_PRELOAD_AHEAD = 4;
export const MAX_BACKGROUND_PRELOAD_CONCURRENCY = 2;

export interface AudioMemoryWindow {
  /** Currently playing track ID (highest priority to fetch into memory). */
  activeId: string | null;
  /**
   * All track IDs allowed to stay in RAM: indices [currentIndex - 1 .. currentIndex + 4].
   * Anything outside this set must be evicted and its Blob URL revoked immediately.
   */
  retainIds: Set<string>;
  /**
   * Ordered upcoming track IDs to preload in the background:
   * indices [currentIndex + 1 .. currentIndex + 4] in exact playback order.
   */
  preloadIds: string[];
}

/**
 * Computes the strict sliding RAM window (-1 to +4 relative to `currentIndex`):
 * - Keeps 1 completed track behind (`currentIndex - 1`) in memory for one more track.
 * - Keeps the active track (`currentIndex`) at priority 0.
 * - Preloads up to 4 upcoming queued tracks (`currentIndex + 1` .. `currentIndex + 4`)
 *   in the background so track transitions are instant with zero lag.
 * - Once playback advances past the second track, the oldest track (`currentIndex - 2`)
 *   falls outside `retainIds` and is evicted from RAM.
 */
export function computeAudioMemoryWindow(
  itemIds: string[],
  currentIndex: number,
  keepPrevious = AUDIO_BUFFER_KEEP_PREVIOUS,
  preloadAhead = AUDIO_BUFFER_PRELOAD_AHEAD,
): AudioMemoryWindow {
  if (itemIds.length === 0 || currentIndex < 0 || currentIndex >= itemIds.length) {
    return {
      activeId: null,
      retainIds: new Set<string>(),
      preloadIds: [],
    };
  }

  const activeId = itemIds[currentIndex];
  const minKeepIdx = Math.max(0, currentIndex - Math.max(0, keepPrevious));
  const maxKeepIdx = Math.min(itemIds.length - 1, currentIndex + Math.max(0, preloadAhead));

  const retainIds = new Set<string>();
  for (let i = minKeepIdx; i <= maxKeepIdx; i += 1) {
    retainIds.add(itemIds[i]);
  }

  const preloadIds: string[] = [];
  for (let i = currentIndex + 1; i <= maxKeepIdx; i += 1) {
    const id = itemIds[i];
    if (id !== activeId && !preloadIds.includes(id)) {
      preloadIds.push(id);
    }
  }

  return {
    activeId,
    retainIds,
    preloadIds,
  };
}

/**
 * Returns cached or in-flight track IDs that are outside the active [-1 .. +4] RAM window
 * and should be aborted / revoked immediately.
 */
export function findEvictableAudioIds(
  trackedIds: Iterable<string>,
  retainIds: Set<string>,
): string[] {
  const toEvict: string[] = [];
  for (const id of trackedIds) {
    if (!retainIds.has(id)) {
      toEvict.push(id);
    }
  }
  return toEvict;
}

/**
 * Returns true when an HTMLAudioElement `.play()` rejection is a normal browser
 * autoplay or rapid pause/play interruption rather than a broken audio stream.
 */
export function isHarmlessAudioPlayError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error ? String((error as { name?: unknown }).name || '') : '';
  return name === 'AbortError' || name === 'NotAllowedError';
}

/**
 * Checks whether an HTTP Content-Type returned by Google Drive indicates an HTML error
 * or virus-scan warning page instead of valid binary audio media.
 */
export function isInvalidAudioContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  const normalized = contentType.trim().toLowerCase();
  return (
    normalized.startsWith('text/html') ||
    normalized.startsWith('application/json') ||
    normalized.startsWith('text/plain')
  );
}

/**
 * Picks the best MIME type for the in-memory Blob so browsers decode M4A/MP3/WAV/OGG reliably.
 */
export function resolveAudioBlobMimeType(
  responseContentType: string | null | undefined,
  artifactMimeType: string | null | undefined,
  fileName?: string,
): string {
  const respType = (responseContentType || '').split(';')[0].trim().toLowerCase();
  if (respType && respType !== 'application/octet-stream' && !isInvalidAudioContentType(respType)) {
    return respType;
  }

  const artType = (artifactMimeType || '').split(';')[0].trim().toLowerCase();
  if (artType && artType.startsWith('audio/')) {
    return artType;
  }

  const lowerName = (fileName || '').toLowerCase();
  if (lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4')) return 'audio/mp4';
  if (lowerName.endsWith('.mp3')) return 'audio/mpeg';
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.ogg') || lowerName.endsWith('.oga')) return 'audio/ogg';
  if (lowerName.endsWith('.webm')) return 'audio/webm';
  if (lowerName.endsWith('.aac')) return 'audio/aac';
  return 'audio/mp4';
}

export interface AudioFetchRequestSpec {
  url: string;
  headers: Record<string, string>;
}

/**
 * Builds the direct Google Drive media fetch spec (OAuth Bearer preferred when present,
 * otherwise public Drive API key). Returns null when neither credential is configured.
 */
export function buildDriveAudioFetchSpec(
  fileId: string,
  accessToken: string | null,
  apiKey: string,
): AudioFetchRequestSpec | null {
  const cleanId = fileId.trim();
  if (!cleanId) return null;

  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media`;
  if (accessToken && accessToken.trim()) {
    return {
      url: base,
      headers: { Authorization: `Bearer ${accessToken.trim()}` },
    };
  }

  const cleanKey = apiKey.trim();
  if (cleanKey) {
    return {
      url: `${base}&key=${encodeURIComponent(cleanKey)}`,
      headers: {},
    };
  }

  return null;
}
