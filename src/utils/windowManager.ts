import type {
  ArtifactCategory,
  ChapterGroup,
  RevisionArtifact,
  SubjectId,
  ViewerWindowInstance,
} from '../types/archive';

export interface ViewportSize {
  width: number;
  height: number;
}

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_WINDOW_WIDTH = 360;
export const MIN_WINDOW_HEIGHT = 280;
const BASE_Z_INDEX = 50;

export function getNextZIndex(windows: ViewerWindowInstance[]): number {
  if (windows.length === 0) return BASE_Z_INDEX;
  return Math.max(...windows.map((w) => w.zIndex)) + 1;
}

/**
 * Clamps a floating window rectangle safely inside the viewport so title bars and resize
 * handles always stay reachable even after browser resizing.
 */
export function clampWindowRect(rect: WindowRect, viewport: ViewportSize): WindowRect {
  const maxWidth = Math.max(MIN_WINDOW_WIDTH, viewport.width - 16);
  const maxHeight = Math.max(MIN_WINDOW_HEIGHT, viewport.height - 24);
  const width = Math.min(Math.max(rect.width, MIN_WINDOW_WIDTH), maxWidth);
  const height = Math.min(Math.max(rect.height, MIN_WINDOW_HEIGHT), maxHeight);

  const minX = Math.min(8, viewport.width - width);
  const maxX = Math.max(8, viewport.width - width - 8);
  const minY = 8;
  const maxY = Math.max(8, viewport.height - 64);

  return {
    x: Math.round(Math.min(Math.max(rect.x, minX), maxX)),
    y: Math.round(Math.min(Math.max(rect.y, minY), maxY)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * Opens a file in a new cascaded floating window, OR focuses & restores its existing
 * window if that exact artifact is already open.
 */
export function openOrFocusWindow(
  windows: ViewerWindowInstance[],
  artifact: RevisionArtifact,
  chapter: ChapterGroup,
  viewport: ViewportSize,
): ViewerWindowInstance[] {
  const nextZ = getNextZIndex(windows);
  const existing = windows.find((w) => w.artifact.id === artifact.id);

  if (existing) {
    return windows.map((w) =>
      w.windowId === existing.windowId
        ? { ...w, zIndex: nextZ, isMinimized: false, artifact, chapter }
        : w,
    );
  }

  const isWideDesktop = viewport.width >= 1100;
  const defaultWidth = isWideDesktop
    ? Math.min(820, Math.max(600, Math.round(viewport.width * 0.54)))
    : Math.min(860, Math.max(MIN_WINDOW_WIDTH, Math.round(viewport.width * 0.72)));
  const defaultHeight = Math.min(
    680,
    Math.max(MIN_WINDOW_HEIGHT, Math.round(viewport.height * 0.78)),
  );

  const stepIndex = windows.length % 6;
  const baseX = isWideDesktop
    ? Math.max(24, viewport.width - defaultWidth - 28 - stepIndex * 34)
    : Math.max(24, Math.round((viewport.width - defaultWidth) / 2) - 40 + stepIndex * 30);
  const baseY = Math.max(24, Math.round((viewport.height - defaultHeight) / 2) - 24 + stepIndex * 24);

  const rect = clampWindowRect(
    {
      x: baseX,
      y: baseY,
      width: defaultWidth,
      height: defaultHeight,
    },
    viewport,
  );

  const newWin: ViewerWindowInstance = {
    windowId: `win-${artifact.id}-${Date.now()}`,
    artifact,
    chapter,
    ...rect,
    zIndex: nextZ,
    isMaximized: false,
    isMinimized: false,
  };

  return [...windows, newWin];
}

export function bringWindowToFront(
  windows: ViewerWindowInstance[],
  windowId: string,
): ViewerWindowInstance[] {
  const target = windows.find((w) => w.windowId === windowId);
  if (!target) return windows;
  const maxZ = Math.max(...windows.map((w) => w.zIndex));
  if (target.zIndex === maxZ && !target.isMinimized) return windows;
  return windows.map((w) =>
    w.windowId === windowId ? { ...w, zIndex: maxZ + 1, isMinimized: false } : w,
  );
}

/**
 * Arranges all currently visible (or minimized) open windows cleanly side-by-side (2 windows)
 * or in a balanced 2-column grid (3+ windows) so students can study multiple artifacts together.
 */
export function tileOpenWindows(
  windows: ViewerWindowInstance[],
  viewport: ViewportSize,
): ViewerWindowInstance[] {
  if (windows.length === 0) return windows;

  const pad = 16;
  const dockReserve = 64;
  const usableW = Math.max(MIN_WINDOW_WIDTH, viewport.width - pad * 2);
  const usableH = Math.max(MIN_WINDOW_HEIGHT, viewport.height - pad * 2 - dockReserve);

  const count = windows.length;
  const cols = count === 1 ? 1 : 2;
  const rows = Math.ceil(count / cols);
  const gap = 12;

  const cellW = Math.max(MIN_WINDOW_WIDTH, Math.floor((usableW - gap * (cols - 1)) / cols));
  const cellH = Math.max(MIN_WINDOW_HEIGHT, Math.floor((usableH - gap * (rows - 1)) / rows));

  return windows.map((w, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const rect = clampWindowRect(
      {
        x: pad + col * (cellW + gap),
        y: pad + row * (cellH + gap),
        width: cellW,
        height: cellH,
      },
      viewport,
    );
    return {
      ...w,
      ...rect,
      isMaximized: false,
      isMinimized: false,
      zIndex: BASE_Z_INDEX + idx + 1,
    };
  });
}

export interface StandaloneViewerParams {
  fileId: string;
  subjectId: SubjectId;
  chapterKey?: string;
  title?: string;
  category?: ArtifactCategory;
  source?: 'drive_public' | 'drive_oauth' | 'demo';
}

/**
 * Builds a clean standalone view-only URL so "Open in New Tab" launches a dedicated full-tab
 * protected viewer without exposing raw Google Drive download endpoints.
 */
export function buildStandaloneViewerUrl(
  artifact: RevisionArtifact,
  chapter: ChapterGroup,
  baseHref?: string,
): string {
  const base =
    baseHref ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://localhost/');
  const url = new URL(base);
  url.searchParams.set('view', artifact.id);
  url.searchParams.set('subject', artifact.subjectId);
  url.searchParams.set('chapter', chapter.chapterKey);
  url.searchParams.set('title', artifact.title);
  url.searchParams.set('cat', artifact.category);
  url.searchParams.set('src', artifact.source);
  return url.toString();
}

export function parseStandaloneViewerParams(search: string): StandaloneViewerParams | null {
  const params = new URLSearchParams(search);
  const fileId = params.get('view')?.trim();
  const subjectRaw = params.get('subject')?.trim();
  if (!fileId || !subjectRaw) return null;

  const validSubjects: SubjectId[] = ['fr', 'audit', 'afm', 'idt', 'dt'];
  if (!validSubjects.includes(subjectRaw as SubjectId)) return null;

  const catRaw = params.get('cat')?.trim() as ArtifactCategory | undefined;
  const srcRaw = params.get('src')?.trim() as
    | 'drive_public'
    | 'drive_oauth'
    | 'demo'
    | undefined;

  return {
    fileId,
    subjectId: subjectRaw as SubjectId,
    chapterKey: params.get('chapter')?.trim() || undefined,
    title: params.get('title')?.trim() || undefined,
    category: catRaw || undefined,
    source: srcRaw || undefined,
  };
}
