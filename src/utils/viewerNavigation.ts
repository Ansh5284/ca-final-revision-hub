import type { RevisionArtifact } from '../types/archive';

/**
 * Returns the next or previous artifact in a chapter list for keyboard / button switching.
 * Optionally skips audio artifacts (which run in the background player instead of viewer windows).
 */
export function getAdjacentArtifact(
  artifacts: RevisionArtifact[],
  currentId: string,
  direction: 'prev' | 'next',
  options: { skipAudio?: boolean; skipExternalModules?: boolean; wrap?: boolean } = {},
): RevisionArtifact | null {
  const { skipAudio = true, skipExternalModules = true, wrap = true } = options;
  const pool = artifacts.filter((a) => {
    if (a.id === currentId) return true;
    if (skipAudio && a.category === 'audio') return false;
    if (skipExternalModules && (a.category === 'module' || Boolean(a.externalRedirectUrl))) {
      return false;
    }
    return true;
  });

  if (pool.length <= 1) return null;

  const currentIdx = pool.findIndex((a) => a.id === currentId);
  if (currentIdx === -1) return pool[0] || null;

  const delta = direction === 'next' ? 1 : -1;
  const rawNext = currentIdx + delta;

  if (rawNext < 0) {
    return wrap ? pool[pool.length - 1] : null;
  }
  if (rawNext >= pool.length) {
    return wrap ? pool[0] : null;
  }
  return pool[rawNext];
}
