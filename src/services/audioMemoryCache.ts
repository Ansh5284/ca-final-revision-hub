import { DRIVE_CONFIG } from '../config/driveConfig';
import type { RevisionArtifact } from '../types/archive';
import {
  buildDriveAudioFetchSpec,
  computeAudioMemoryWindow,
  findEvictableAudioIds,
  isInvalidAudioContentType,
  MAX_BACKGROUND_PRELOAD_CONCURRENCY,
  resolveAudioBlobMimeType,
} from '../utils/audioBufferWindow';
import { getAccessToken } from './googleAuth';

export type AudioBufferStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface AudioBufferSnapshot {
  id: string;
  status: AudioBufferStatus;
  objectUrl: string | null;
  progress: number | null; // 0..100 when Content-Length is known, null otherwise
  byteLength: number;
  errorMessage: string | null;
}

interface InternalEntry extends AudioBufferSnapshot {
  controller: AbortController | null;
  isActivePriority: boolean;
}

type CacheListener = () => void;

const RETRY_DELAYS_MS = [450, 1100];

const entries = new Map<string, InternalEntry>();
const listeners = new Set<CacheListener>();

// Current sliding window state tracked by the background queue bar
let windowActiveId: string | null = null;
let windowRetainIds = new Set<string>();
let windowPreloadIds: string[] = [];
let windowArtifactLookup = new Map<string, RevisionArtifact>();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

export function subscribeAudioMemoryCache(listener: CacheListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAudioBufferSnapshot(artifactId: string): AudioBufferSnapshot | null {
  const entry = entries.get(artifactId);
  if (!entry) return null;
  return {
    id: entry.id,
    status: entry.status,
    objectUrl: entry.objectUrl,
    progress: entry.progress,
    byteLength: entry.byteLength,
    errorMessage: entry.errorMessage,
  };
}

export function getAllAudioBufferSnapshots(): Record<string, AudioBufferSnapshot> {
  const out: Record<string, AudioBufferSnapshot> = {};
  for (const [id, entry] of entries.entries()) {
    out[id] = {
      id: entry.id,
      status: entry.status,
      objectUrl: entry.objectUrl,
      progress: entry.progress,
      byteLength: entry.byteLength,
      errorMessage: entry.errorMessage,
    };
  }
  return out;
}

function evictEntry(artifactId: string) {
  const entry = entries.get(artifactId);
  if (!entry) return;

  if (entry.controller) {
    try {
      entry.controller.abort();
    } catch {
      // Ignore abort errors
    }
  }
  if (entry.objectUrl) {
    try {
      URL.revokeObjectURL(entry.objectUrl);
    } catch {
      // Ignore revoke errors
    }
  }
  entries.delete(artifactId);
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function downloadAudioBlob(
  artifact: RevisionArtifact,
  signal: AbortSignal,
  onProgress: (pct: number | null) => void,
): Promise<{ blob: Blob; byteLength: number }> {
  const token = await getAccessToken();
  const spec = buildDriveAudioFetchSpec(artifact.id, token, DRIVE_CONFIG.apiKey);
  if (!spec) {
    throw new Error('Google Drive API key or sign-in token is not configured for direct audio loading.');
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    try {
      const resp = await fetch(spec.url, {
        headers: spec.headers,
        signal,
        cache: 'no-store',
      });

      if (!resp.ok) {
        const retryable = resp.status === 429 || resp.status >= 500;
        const err = new Error(`Google Drive audio fetch failed (${resp.status})`);
        if (retryable && attempt < RETRY_DELAYS_MS.length) {
          lastError = err;
          await sleepWithAbort(RETRY_DELAYS_MS[attempt], signal);
          continue;
        }
        throw err;
      }

      const contentType = resp.headers.get('content-type');
      if (isInvalidAudioContentType(contentType)) {
        throw new Error('Drive returned a non-audio response for this file.');
      }

      const mimeType = resolveAudioBlobMimeType(
        contentType,
        artifact.mimeType,
        artifact.rawFileName || artifact.title,
      );

      const totalBytesHeader = resp.headers.get('content-length');
      const totalBytes = totalBytesHeader ? Number.parseInt(totalBytesHeader, 10) : 0;

      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        let lastReportedPct = -1;
        let lastNotifyTime = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (signal.aborted) {
            try {
              await reader.cancel();
            } catch {
              // Ignore reader cancel errors
            }
            throw new DOMException('Aborted', 'AbortError');
          }
          if (value && value.byteLength > 0) {
            chunks.push(value);
            received += value.byteLength;
            if (totalBytes > 0) {
              const pct = Math.min(99, Math.floor((received / totalBytes) * 100));
              const now = Date.now();
              if (pct >= lastReportedPct + 4 || now - lastNotifyTime >= 140) {
                lastReportedPct = pct;
                lastNotifyTime = now;
                onProgress(pct);
              }
            }
          }
        }

        if (received === 0) {
          throw new Error('Empty audio stream received from Google Drive.');
        }

        const blob = new Blob(chunks, { type: mimeType });
        onProgress(100);
        return { blob, byteLength: received };
      }

      // Fallback if ReadableStream is unavailable
      const rawBlob = await resp.blob();
      if (rawBlob.size === 0) {
        throw new Error('Empty audio blob received from Google Drive.');
      }
      const typedBlob =
        rawBlob.type && !isInvalidAudioContentType(rawBlob.type)
          ? rawBlob
          : new Blob([rawBlob], { type: mimeType });
      onProgress(100);
      return { blob: typedBlob, byteLength: typedBlob.size };
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw err;
      }
      lastError = err;
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleepWithAbort(RETRY_DELAYS_MS[attempt], signal);
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Audio download failed.');
}

function startDownload(
  artifact: RevisionArtifact,
  isActivePriority: boolean,
  enforceWindowRetention: boolean,
) {
  const existing = entries.get(artifact.id);
  if (existing && (existing.status === 'ready' || existing.status === 'loading')) {
    if (isActivePriority) {
      existing.isActivePriority = true;
    }
    return;
  }

  // Clean up any stale error/objectUrl entry before starting fresh
  if (existing) {
    evictEntry(artifact.id);
  }

  const controller = new AbortController();
  const entry: InternalEntry = {
    id: artifact.id,
    status: 'loading',
    objectUrl: null,
    progress: 0,
    byteLength: 0,
    errorMessage: null,
    controller,
    isActivePriority,
  };
  entries.set(artifact.id, entry);
  notifyListeners();

  void downloadAudioBlob(artifact, controller.signal, (pct) => {
    const current = entries.get(artifact.id);
    if (!current || current.controller !== controller) return;
    current.progress = pct;
    notifyListeners();
  })
    .then(({ blob, byteLength }) => {
      const current = entries.get(artifact.id);
      if (
        controller.signal.aborted ||
        !current ||
        current.controller !== controller ||
        (enforceWindowRetention && !windowRetainIds.has(artifact.id))
      ) {
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      current.status = 'ready';
      current.objectUrl = objectUrl;
      current.progress = 100;
      current.byteLength = byteLength;
      current.errorMessage = null;
      current.controller = null;
      notifyListeners();

      // Now that a slot freed up (especially if active track finished), schedule next background preloads
      scheduleWindowDownloads();
    })
    .catch((err: unknown) => {
      const current = entries.get(artifact.id);
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        !current ||
        current.controller !== controller
      ) {
        return;
      }

      current.status = 'error';
      current.controller = null;
      current.errorMessage =
        err instanceof Error ? err.message : 'Unable to buffer audio file into memory.';
      notifyListeners();

      scheduleWindowDownloads();
    });
}

function scheduleWindowDownloads() {
  if (!windowActiveId) return;

  // 1. Highest priority: ensure the currently playing track is buffered first
  const activeArtifact = windowArtifactLookup.get(windowActiveId);
  if (activeArtifact && activeArtifact.drivePreviewUrl) {
    const activeEntry = entries.get(windowActiveId);
    if (!activeEntry) {
      startDownload(activeArtifact, true, true);
      return; // Give 100% bandwidth to active track until it finishes loading
    }
    if (activeEntry.status === 'loading') {
      return; // Wait until active track is ready before consuming bandwidth on background preloads
    }
  }

  // 2. Active track is ready (or demo/error): preload upcoming tracks +1..+4 in order
  let inFlightBackground = 0;
  for (const entry of entries.values()) {
    if (entry.status === 'loading' && !entry.isActivePriority) {
      inFlightBackground += 1;
    }
  }

  for (const nextId of windowPreloadIds) {
    if (inFlightBackground >= MAX_BACKGROUND_PRELOAD_CONCURRENCY) break;
    const artifact = windowArtifactLookup.get(nextId);
    if (!artifact || !artifact.drivePreviewUrl) continue;

    const existing = entries.get(nextId);
    if (existing && (existing.status === 'ready' || existing.status === 'loading' || existing.status === 'error')) {
      continue;
    }

    startDownload(artifact, false, true);
    inFlightBackground += 1;
  }
}

/**
 * Synchronizes the in-memory audio cache with the current queue and active track index.
 * Strictly enforces the [-1 .. +4] memory window:
 * - Retains previous track (-1) for one more track, then evicts & revokes Blob URL at -2.
 * - Downloads the active track (0) first at full bandwidth.
 * - Preloads up to 4 upcoming tracks (+1 .. +4) in the background in playback order.
 */
export function syncAudioBufferWindow(artifacts: RevisionArtifact[], currentIndex: number) {
  const ids = artifacts.map((a) => a.id);
  const win = computeAudioMemoryWindow(ids, currentIndex);

  windowActiveId = win.activeId;
  windowRetainIds = win.retainIds;
  windowPreloadIds = win.preloadIds;
  windowArtifactLookup = new Map(artifacts.map((a) => [a.id, a]));

  // Evict and release RAM for any track outside [-1 .. +4]
  const evictIds = findEvictableAudioIds(entries.keys(), win.retainIds);
  let evictedAny = false;
  for (const id of evictIds) {
    evictEntry(id);
    evictedAny = true;
  }

  // Mark active priority flag cleanly
  for (const [id, entry] of entries.entries()) {
    entry.isActivePriority = id === win.activeId;
  }

  if (evictedAny) {
    notifyListeners();
  }

  scheduleWindowDownloads();
}

/**
 * Forces a fresh download retry for a specific track (e.g., after a transient error or
 * clicking "Retry Native Player" from the Drive fallback bar).
 */
export function retryAudioTrackBuffer(artifact: RevisionArtifact, isActive = true) {
  if (!artifact.drivePreviewUrl) return;
  evictEntry(artifact.id);
  windowArtifactLookup.set(artifact.id, artifact);
  windowRetainIds.add(artifact.id);
  startDownload(artifact, isActive, false);
}

/**
 * Standalone helper for single-track viewer windows (`ProtectedViewerWindow.tsx`) so they
 * benefit from the same full-Blob in-memory download & retry resilience.
 */
export function ensureStandaloneAudioBuffered(artifact: RevisionArtifact) {
  if (!artifact.drivePreviewUrl) return;
  windowArtifactLookup.set(artifact.id, artifact);
  windowRetainIds.add(artifact.id);
  const existing = entries.get(artifact.id);
  if (!existing || existing.status === 'error') {
    startDownload(artifact, true, false);
  }
}

/**
 * Releases every buffered audio Blob from browser memory immediately.
 */
export function clearAudioMemoryCache() {
  windowActiveId = null;
  windowRetainIds = new Set<string>();
  windowPreloadIds = [];
  windowArtifactLookup.clear();

  for (const id of Array.from(entries.keys())) {
    evictEntry(id);
  }
  notifyListeners();
}
