import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Columns2,
  Film,
  Headphones,
  MonitorPlay,
  X,
} from 'lucide-react';
import type { RevisionArtifact, ViewerWindowInstance } from '../types/archive';

interface WindowDockProps {
  windows: ViewerWindowInstance[];
  focusedWindowId: string | null;
  hasAudioBar?: boolean;
  onFocusOrRestore: (windowId: string) => void;
  onCloseWindow: (windowId: string) => void;
  onTileWindows: () => void;
  onCloseAll: () => void;
}

function DockCategoryIcon({ category }: { category: RevisionArtifact['category'] }) {
  if (category === 'slides') return <MonitorPlay className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  if (category === 'infographic') return <BarChart3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  if (category === 'audio') return <Headphones className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  if (category === 'video') return <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  if (category === 'practice_qa') return <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  return <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
}

export function WindowDock({
  windows,
  focusedWindowId,
  hasAudioBar = false,
  onFocusOrRestore,
  onCloseWindow,
  onTileWindows,
  onCloseAll,
}: WindowDockProps) {
  if (windows.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Open file windows"
      data-testid="window-dock"
      className={`fixed left-1/2 -translate-x-1/2 z-[800] max-w-[calc(100vw-1.5rem)] bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl px-2.5 py-2 flex items-center gap-2 transition-[bottom] ${
        hasAudioBar ? 'bottom-[72px] sm:bottom-[64px]' : 'bottom-3'
      }`}
    >
      <div className="flex items-center gap-1.5 overflow-x-auto max-w-[65vw] sm:max-w-[70vw]">
        {windows.map((win) => {
          const isActive = win.windowId === focusedWindowId && !win.isMinimized;
          return (
            <div
              key={win.windowId}
              className={`inline-flex items-center rounded-xl border text-xs font-medium shrink-0 transition-colors ${
                isActive
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : win.isMinimized
                    ? 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/80'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => onFocusOrRestore(win.windowId)}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 max-w-[160px] sm:max-w-[200px]"
                title={win.artifact.title}
              >
                <DockCategoryIcon category={win.artifact.category} />
                <span className="truncate">{win.artifact.title}</span>
              </button>
              <button
                type="button"
                onClick={() => onCloseWindow(win.windowId)}
                aria-label={`Close ${win.artifact.title} from taskbar`}
                className={`p-1.5 rounded-r-xl transition-colors ${
                  isActive
                    ? 'text-blue-100 hover:text-white hover:bg-[#1D4ED8]'
                    : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                }`}
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      {windows.length >= 2 && (
        <button
          type="button"
          onClick={onTileWindows}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#EFF6FF] hover:bg-blue-100 text-[#2563EB] text-xs font-semibold border border-blue-200 transition-colors whitespace-nowrap shrink-0"
          title="Arrange open windows side by side"
        >
          <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Tile</span>
        </button>
      )}

      <button
        type="button"
        onClick={onCloseAll}
        className="px-2 py-1.5 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
      >
        Close all
      </button>
    </div>
  );
}
