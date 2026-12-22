import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GripHorizontal, GripVertical, FileUp, Image as ImageIcon, PenLine } from 'lucide-react';
import {
  clampStudioSplitPercent,
  getStudioSplitPresetPercent,
  STUDIO_SPLIT_MAX_PERCENT,
  STUDIO_SPLIT_MIN_PERCENT,
  type StudioSplitOrientation,
  type StudioSplitPreset,
} from '../utils/descriptiveEngine';

interface ResizableStudioSplitProps {
  orientation: StudioSplitOrientation;
  splitPercent: number;
  onSplitChange: (nextPercent: number) => void;
  isFullScreen: boolean;
  questionPane: React.ReactNode;
  workspacePane: React.ReactNode;
  onQuickOpenMode?: (mode: 'typed' | 'pdf' | 'images') => void;
}

export const ResizableStudioSplit: React.FC<ResizableStudioSplitProps> = ({
  orientation,
  splitPercent,
  onSplitChange,
  isFullScreen,
  questionPane,
  workspacePane,
  onQuickOpenMode,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDesktopWide, setIsDesktopWide] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );

  useEffect(() => {
    const onResize = () => setIsDesktopWide(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Horizontal side-by-side split only applies on lg+ viewports; mobile/tablet always stacks vertically
  const effectiveOrientation: StudioSplitOrientation =
    orientation === 'horizontal' && isDesktopWide ? 'horizontal' : 'vertical';

  const isNotebookFullQuestion = splitPercent >= 88;
  const activePreset: StudioSplitPreset | null =
    splitPercent >= 88
      ? 'question'
      : splitPercent <= (effectiveOrientation === 'horizontal' ? 26 : 18)
        ? 'canvas'
        : Math.abs(splitPercent - getStudioSplitPresetPercent('balanced', effectiveOrientation)) <= 6
          ? 'balanced'
          : null;

  const updateFromClientPos = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (effectiveOrientation === 'horizontal') {
        if (rect.width <= 0) return;
        const pct = ((clientX - rect.left) / rect.width) * 100;
        onSplitChange(clampStudioSplitPercent(pct));
      } else {
        if (rect.height <= 0) return;
        const pct = ((clientY - rect.top) / rect.height) * 100;
        onSplitChange(clampStudioSplitPercent(pct));
      }
    },
    [effectiveOrientation, onSplitChange],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore clicks on preset buttons embedded inside the divider bar
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.preventDefault();
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleDividerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const step = e.shiftKey ? 10 : 5;
    if (
      (effectiveOrientation === 'vertical' && e.key === 'ArrowDown') ||
      (effectiveOrientation === 'horizontal' && e.key === 'ArrowRight')
    ) {
      e.preventDefault();
      onSplitChange(clampStudioSplitPercent(splitPercent + step));
    } else if (
      (effectiveOrientation === 'vertical' && e.key === 'ArrowUp') ||
      (effectiveOrientation === 'horizontal' && e.key === 'ArrowLeft')
    ) {
      e.preventDefault();
      onSplitChange(clampStudioSplitPercent(splitPercent - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSplitChange(STUDIO_SPLIT_MIN_PERCENT);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSplitChange(STUDIO_SPLIT_MAX_PERCENT);
    }
  };

  const applyPreset = (preset: StudioSplitPreset) => {
    onSplitChange(getStudioSplitPresetPercent(preset, effectiveOrientation));
  };

  const handleExpandWorkspace = (mode: 'typed' | 'pdf' | 'images') => {
    onSplitChange(getStudioSplitPresetPercent('balanced', effectiveOrientation));
    onQuickOpenMode?.(mode);
  };

  const containerHeightClass = isFullScreen
    ? 'flex-1 min-h-0'
    : 'h-[calc(100vh-9.5rem)] min-h-[580px]';

  if (effectiveOrientation === 'horizontal') {
    return (
      <div
        ref={containerRef}
        data-testid="resizable-studio-split"
        data-orientation="horizontal"
        data-split-percent={splitPercent}
        className={`flex flex-row w-full overflow-hidden ${containerHeightClass} ${
          isDragging ? 'select-none cursor-col-resize' : ''
        } ${isFullScreen ? '' : 'rounded-xl border border-slate-200 bg-white shadow-xs'}`}
      >
        {/* Left: Resizable Question Pane */}
        <section
          data-testid="question-pane"
          aria-label="Question pane"
          style={{ width: isNotebookFullQuestion ? 'calc(100% - 52px)' : `${splitPercent}%` }}
          className="h-full overflow-y-auto bg-white shrink-0"
        >
          {questionPane}
        </section>

        {/* Vertical Drag Divider */}
        <div
          role="separator"
          tabIndex={0}
          data-testid="studio-split-divider"
          aria-orientation="vertical"
          aria-label="Resize question and answer canvas panes"
          aria-valuemin={STUDIO_SPLIT_MIN_PERCENT}
          aria-valuemax={STUDIO_SPLIT_MAX_PERCENT}
          aria-valuenow={Math.round(splitPercent)}
          title="Drag left or right to resize Question and Canvas (double-click to reset)"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => applyPreset('balanced')}
          onKeyDown={handleDividerKeyDown}
          className={`w-3 shrink-0 flex flex-col items-center justify-center border-x border-slate-200 transition-colors touch-none cursor-col-resize focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
            isDragging ? 'bg-sky-100 border-sky-400' : 'bg-slate-100 hover:bg-sky-50'
          }`}
        >
          <GripVertical
            className={`w-3.5 h-3.5 ${isDragging ? 'text-sky-700' : 'text-slate-400'}`}
          />
        </div>

        {/* Right: Resizable Answer Workspace OR Slim Notebook Restore Strip */}
        {isNotebookFullQuestion ? (
          <div
            data-testid="canvas-pane-collapsed"
            className="w-10 shrink-0 h-full bg-slate-50 flex flex-col items-center justify-center gap-3 py-4"
          >
            <button
              type="button"
              onClick={() => handleExpandWorkspace('typed')}
              title="Restore Answer Canvas"
              aria-label="Restore Answer Canvas"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <PenLine className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleExpandWorkspace('pdf')}
              title="Upload PDF Answer"
              aria-label="Upload PDF Answer"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleExpandWorkspace('images')}
              title="Upload Handwritten Photos"
              aria-label="Upload Handwritten Photos"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <section
            data-testid="canvas-pane"
            aria-label="Answer workspace pane"
            className="flex-1 min-w-0 h-full overflow-y-auto bg-slate-50/70"
          >
            {workspacePane}
          </section>
        )}
      </div>
    );
  }

  // Default: Top Question / Bottom Answer Canvas Resizable Split
  return (
    <div
      ref={containerRef}
      data-testid="resizable-studio-split"
      data-orientation="vertical"
      data-split-percent={splitPercent}
      className={`flex flex-col w-full overflow-hidden ${containerHeightClass} ${
        isDragging ? 'select-none cursor-row-resize' : ''
      } ${isFullScreen ? '' : 'rounded-xl border border-slate-200 bg-white shadow-xs'}`}
    >
      {/* Top: Resizable Question Pane */}
      <section
        data-testid="question-pane"
        aria-label="Question pane"
        style={isNotebookFullQuestion ? undefined : { height: `${splitPercent}%` }}
        className={`w-full overflow-y-auto bg-white ${
          isNotebookFullQuestion ? 'flex-1 min-h-0' : 'shrink-0'
        }`}
      >
        {questionPane}
      </section>

      {/* Horizontal Drag Divider with 1-click Notebook / Split / Canvas Presets */}
      <div
        role="separator"
        tabIndex={0}
        data-testid="studio-split-divider"
        aria-orientation="horizontal"
        aria-label="Resize question and answer canvas panes"
        aria-valuemin={STUDIO_SPLIT_MIN_PERCENT}
        aria-valuemax={STUDIO_SPLIT_MAX_PERCENT}
        aria-valuenow={Math.round(splitPercent)}
        title="Drag up or down to resize Question and Canvas (double-click to reset)"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => applyPreset('balanced')}
        onKeyDown={handleDividerKeyDown}
        className={`h-8 shrink-0 px-3 sm:px-4 flex items-center justify-between gap-2 border-y border-slate-200 transition-colors touch-none cursor-row-resize focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          isDragging ? 'bg-sky-50 border-sky-400' : 'bg-slate-100/90 hover:bg-slate-100'
        }`}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 pointer-events-none select-none">
          <GripHorizontal
            className={`w-4 h-4 shrink-0 ${isDragging ? 'text-sky-700' : 'text-slate-400'}`}
          />
          <span className="hidden sm:inline">Drag to resize Question / Canvas</span>
          <span className="sm:hidden">Drag to resize</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              { id: 'question', label: 'Full Question' },
              { id: 'balanced', label: 'Split' },
              { id: 'canvas', label: 'Focus Canvas' },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded whitespace-nowrap transition-colors cursor-pointer ${
                activePreset === preset.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom: Resizable Answer Workspace OR Slim Notebook Footer */}
      {isNotebookFullQuestion ? (
        <div
          data-testid="canvas-pane-collapsed"
          className="shrink-0 px-4 py-2 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"
        >
          <span className="font-medium text-slate-700">
            Notebook reading mode — Question expanded full height
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleExpandWorkspace('typed')}
              className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-400 text-slate-800 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <PenLine className="w-3.5 h-3.5" />
              Open Canvas
            </button>
            <button
              type="button"
              onClick={() => handleExpandWorkspace('pdf')}
              className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-400 text-slate-800 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              Upload PDF
            </button>
            <button
              type="button"
              onClick={() => handleExpandWorkspace('images')}
              className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 hover:border-slate-400 text-slate-800 rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Photos
            </button>
          </div>
        </div>
      ) : (
        <section
          data-testid="canvas-pane"
          aria-label="Answer workspace pane"
          className="flex-1 min-h-0 w-full overflow-y-auto bg-slate-50/70"
        >
          {workspacePane}
        </section>
      )}
    </div>
  );
};
