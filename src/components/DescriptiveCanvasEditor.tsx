import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  Code2,
  Italic,
  List,
  Save,
  SquareDashedMousePointer,
  Table2,
  Underline,
} from 'lucide-react';
import { DrawableTableBlock } from './DrawableTableBlock';
import {
  countAnswerWords,
  createBlankTable,
  insertTableIntoSegments,
  normalizeSheetSegments,
  serializeAnswerPageToMarkdown,
  type DrawableTableSegment,
  type RichTextSegment,
  type SheetSegment,
} from '../utils/descriptiveCanvas';

export interface CanvasEditorHandle {
  insertValue: (text: string) => void;
  insertMatrixTable: (rows: string[][]) => void;
}

interface DescriptiveCanvasEditorProps {
  segments: SheetSegment[];
  onChange: (next: SheetSegment[]) => void;
  onManualSave: () => void;
  lastSavedLabel: string | null;
  editorRef?: React.MutableRefObject<CanvasEditorHandle | null>;
  isFullScreen?: boolean;
}

interface RichTextFlowBlockProps {
  segment: RichTextSegment;
  isFirst: boolean;
  onHtmlChange: (nextHtml: string) => void;
  onFocusBlock: (el: HTMLDivElement) => void;
}

const RichTextFlowBlock: React.FC<RichTextFlowBlockProps> = ({
  segment,
  isFirst,
  onHtmlChange,
  onFocusBlock,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastHtmlRef = useRef<string>(segment.html);

  // Sync external changes (like switching question/sub-part or loading from vault) cleanly without breaking cursor
  useEffect(() => {
    if (!ref.current) return;
    if (ref.current.innerHTML !== segment.html && lastHtmlRef.current !== segment.html) {
      ref.current.innerHTML = segment.html;
      lastHtmlRef.current = segment.html;
    }
  }, [segment.html]);

  useEffect(() => {
    if (ref.current && segment.html) {
      ref.current.innerHTML = segment.html;
      lastHtmlRef.current = segment.html;
    }
    // Mount initialization only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={isFirst ? 'Answer writing canvas' : 'Continue writing answer'}
      data-placeholder={
        isFirst
          ? 'Start writing your answer here... Use Ctrl+B (bold), Ctrl+U (underline), Ctrl+T to insert an R×C table, or hold Ctrl + Drag to draw a table box by hand.'
          : 'Continue writing below table...'
      }
      onFocus={(e) => onFocusBlock(e.currentTarget)}
      onInput={(e) => {
        const html = e.currentTarget.innerHTML;
        lastHtmlRef.current = html;
        onHtmlChange(html);
      }}
      className="min-h-[120px] w-full outline-none text-[15px] leading-relaxed text-slate-900 empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 empty:before:pointer-events-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
    />
  );
};

export const DescriptiveCanvasEditor: React.FC<DescriptiveCanvasEditorProps> = ({
  segments,
  onChange,
  onManualSave,
  lastSavedLabel,
  editorRef,
  isFullScreen = false,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const activeTextElRef = useRef<HTMLDivElement | null>(null);
  const activeSegmentIdxRef = useRef<number>(0);
  const activeTableCellRef = useRef<{ tableId: string; rowIdx: number; colIdx: number } | null>(
    null,
  );

  const [showTablePicker, setShowTablePicker] = useState(false);
  const [tableRowsInput, setTableRowsInput] = useState(3);
  const [tableColsInput, setTableColsInput] = useState(3);
  const [hoverGrid, setHoverGrid] = useState<{ r: number; c: number } | null>(null);
  const [drawBoxMode, setDrawBoxMode] = useState(false);
  const [showMarkdownPreview, setShowMarkdownPreview] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  // Live Ctrl+Drag or Draw-Box-Mode rectangle state
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const markdown = useMemo(() => serializeAnswerPageToMarkdown(segments), [segments]);
  const wordCount = useMemo(() => countAnswerWords(markdown), [markdown]);

  const insertNewTable = useCallback(
    (rows: number, cols: number) => {
      const tbl = createBlankTable(rows, cols);
      const next = insertTableIntoSegments(segments, tbl, activeSegmentIdxRef.current);
      onChange(next);
      setShowTablePicker(false);
    },
    [segments, onChange],
  );

  const insertMatrixTable = useCallback(
    (matrix: string[][]) => {
      if (matrix.length === 0 || matrix[0].length === 0) return;
      const tbl = createBlankTable(matrix.length, matrix[0].length);
      tbl.rows = matrix.map((r) => [...r]);
      const next = insertTableIntoSegments(segments, tbl, activeSegmentIdxRef.current);
      onChange(next);
    },
    [segments, onChange],
  );

  const insertValue = useCallback(
    (text: string) => {
      // If user last focused a table cell, insert into that table cell cleanly
      const cellTarget = activeTableCellRef.current;
      if (cellTarget) {
        const tableSeg = segments.find(
          (s): s is DrawableTableSegment => s.type === 'table' && s.id === cellTarget.tableId,
        );
        if (tableSeg && tableSeg.rows[cellTarget.rowIdx]) {
          const updated: DrawableTableSegment = {
            ...tableSeg,
            rows: tableSeg.rows.map((r, ri) =>
              ri === cellTarget.rowIdx
                ? r.map((c, ci) =>
                    ci === cellTarget.colIdx ? (c ? `${c} ${text}` : text) : c,
                  )
                : r,
            ),
          };
          onChange(segments.map((s) => (s.id === updated.id ? updated : s)));
          return;
        }
      }

      // Otherwise insert at active rich text block cursor (or append to last rich_text block)
      const textEl = activeTextElRef.current;
      if (textEl && document.body.contains(textEl)) {
        textEl.focus();
        document.execCommand('insertText', false, text);
        const idx = activeSegmentIdxRef.current;
        const targetSeg = segments[idx];
        if (targetSeg && targetSeg.type === 'rich_text') {
          onChange(
            segments.map((s, i) =>
              i === idx ? { ...s, html: textEl.innerHTML } : s,
            ),
          );
          return;
        }
      }

      // Fallback: append to last rich_text segment
      const lastTextIdx = [...segments].reverse().findIndex((s) => s.type === 'rich_text');
      if (lastTextIdx >= 0) {
        const realIdx = segments.length - 1 - lastTextIdx;
        const seg = segments[realIdx] as RichTextSegment;
        const sep = seg.html.trim() ? ' ' : '';
        onChange(
          segments.map((s, i) =>
            i === realIdx ? { ...seg, html: `${seg.html}${sep}${text}` } : s,
          ),
        );
      }
    },
    [segments, onChange],
  );

  // Expose imperative handle for Calculator / Saved Variables insertion
  useEffect(() => {
    if (!editorRef) return;
    editorRef.current = { insertValue, insertMatrixTable };
    return () => {
      editorRef.current = null;
    };
  }, [editorRef, insertValue, insertMatrixTable]);

  // Ctrl+T opens quick R×C table creator; Ctrl+S triggers manual save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 't') {
          e.preventDefault();
          setShowTablePicker((prev) => !prev);
        } else if (key === 's') {
          e.preventDefault();
          onManualSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onManualSave]);

  const applyFormatCommand = (cmd: 'bold' | 'italic' | 'underline' | 'insertUnorderedList') => {
    const el = activeTextElRef.current;
    if (el) {
      el.focus();
      document.execCommand(cmd, false);
      const idx = activeSegmentIdxRef.current;
      const seg = segments[idx];
      if (seg && seg.type === 'rich_text') {
        onChange(segments.map((s, i) => (i === idx ? { ...seg, html: el.innerHTML } : s)));
      }
    }
  };

  // Freehand Ctrl + Drag (or Draw Box mode) creates an outer 1x1 box right on the sheet
  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !drawBoxMode) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    const rect = sheetRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setDragBox({ startX: x, startY: y, currX: x, currY: y });
  };

  useEffect(() => {
    if (!dragBox) return;
    const onMove = (e: PointerEvent) => {
      const rect = sheetRef.current?.getBoundingClientRect();
      if (!rect) return;
      setDragBox((prev) =>
        prev
          ? {
              ...prev,
              currX: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
              currY: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
            }
          : prev,
      );
    };
    const onUp = () => {
      const width = Math.abs(dragBox.currX - dragBox.startX);
      const height = Math.abs(dragBox.currY - dragBox.startY);
      if (width > 36 && height > 24) {
        // Create clean 1x1 outer rectangle box so the user can slice rows/columns edge-to-edge by hand!
        const boxTable = createBlankTable(1, 1);
        boxTable.rowHeights = [Math.min(180, Math.max(56, Math.round(height)))];
        onChange(insertTableIntoSegments(segments, boxTable, activeSegmentIdxRef.current));
        setDrawBoxMode(false);
      }
      setDragBox(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragBox, onChange, segments]);

  const handleDeleteSegment = (id: string) => {
    const remaining = segments.filter((s) => s.id !== id);
    onChange(normalizeSheetSegments(remaining));
  };

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
      {/* Slim Single-Line Writing & Table Toolbar */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            title="Bold (Ctrl+B)"
            aria-label="Bold"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormatCommand('bold');
            }}
            className="p-1.5 rounded-md text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Italic (Ctrl+I)"
            aria-label="Italic"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormatCommand('italic');
            }}
            className="p-1.5 rounded-md text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Underline (Ctrl+U)"
            aria-label="Underline"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormatCommand('underline');
            }}
            className="p-1.5 rounded-md text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <Underline className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Bullet List"
            aria-label="Bullet list"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormatCommand('insertUnorderedList');
            }}
            className="p-1.5 rounded-md text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            <List className="w-4 h-4" />
          </button>

          <span className="w-px h-4 bg-slate-300 mx-1" aria-hidden="true" />

          {/* R x C Table Creator (Ctrl+T) + Hand-Draw Table Box */}
          <div data-tour="desc-studio-table" className="inline-flex items-center gap-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowTablePicker((prev) => !prev)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                showTablePicker
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              Table
              <span className="text-[10px] opacity-60 hidden sm:inline">Ctrl+T</span>
            </button>

            {showTablePicker && (
              <div
                data-testid="table-picker-popover"
                className="absolute left-0 top-full mt-1.5 z-40 w-60 p-3 bg-white border border-slate-200 rounded-xl shadow-xl space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Insert Table</span>
                  <span className="font-mono text-sky-700">
                    {hoverGrid
                      ? `${hoverGrid.r} × ${hoverGrid.c}`
                      : `${tableRowsInput} × ${tableColsInput}`}
                  </span>
                </div>

                {/* Interactive 6×6 Quick Grid Picker */}
                <div
                  className="grid grid-cols-6 gap-1"
                  onMouseLeave={() => setHoverGrid(null)}
                >
                  {Array.from({ length: 6 }).map((_, rIdx) =>
                    Array.from({ length: 6 }).map((__, cIdx) => {
                      const r = rIdx + 1;
                      const c = cIdx + 1;
                      const active = hoverGrid ? r <= hoverGrid.r && c <= hoverGrid.c : false;
                      return (
                        <button
                          key={`${r}-${c}`}
                          type="button"
                          aria-label={`Insert ${r} by ${c} table`}
                          onMouseEnter={() => setHoverGrid({ r, c })}
                          onClick={() => insertNewTable(r, c)}
                          className={`h-5 rounded-xs border transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-500 border-sky-600'
                              : 'bg-slate-50 border-slate-200 hover:border-sky-400'
                          }`}
                        />
                      );
                    }),
                  )}
                </div>

                {/* Custom R x C Input */}
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    aria-label="Rows"
                    value={tableRowsInput}
                    onChange={(e) => setTableRowsInput(Math.max(1, Number(e.target.value) || 1))}
                    className="w-14 px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                  />
                  <span className="text-xs text-slate-400">×</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    aria-label="Columns"
                    value={tableColsInput}
                    onChange={(e) => setTableColsInput(Math.max(1, Number(e.target.value) || 1))}
                    className="w-14 px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => insertNewTable(tableRowsInput, tableColsInput)}
                    className="flex-1 py-1 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Hand-Draw Table Box Mode (or Hold Ctrl + Drag) */}
          <button
            type="button"
            onClick={() => setDrawBoxMode((d) => !d)}
            title="Draw a rectangle box by hand (or hold Ctrl + Drag anywhere on sheet), then draw column/row lines across its edges"
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              drawBoxMode
                ? 'bg-sky-600 text-white'
                : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            <SquareDashedMousePointer className="w-3.5 h-3.5" />
            {drawBoxMode ? 'Drag on Sheet to Draw Box' : 'Draw Table (Ctrl+Drag)'}
          </button>
          </div>
        </div>

        {/* Right Side: Markdown Toggle + Word Count + Manual Save */}
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="font-mono tabular-nums hidden sm:inline">{wordCount} words</span>
          {lastSavedLabel && (
            <span className="text-[11px] text-emerald-700 hidden md:inline">
              {lastSavedLabel}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowMarkdownPreview((m) => !m)}
            className={`px-2 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
              showMarkdownPreview
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            MD
          </button>
          <button
            type="button"
            onClick={onManualSave}
            className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 text-slate-800 hover:bg-slate-100 rounded-md inline-flex items-center gap-1 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </div>

      {/* Main Writing & Drawing Paper Surface */}
      {showMarkdownPreview ? (
        <div className="p-5 bg-slate-950 text-slate-100 min-h-[420px] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">
              Generated Markdown (sent to CA Craft AI Examiner)
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(markdown).catch(() => {});
                setCopiedMd(true);
                setTimeout(() => setCopiedMd(false), 1600);
              }}
              className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-100 rounded inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedMd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : null}
              {copiedMd ? 'Copied' : 'Copy Markdown'}
            </button>
          </div>
          <pre
            data-testid="markdown-preview-output"
            className="text-xs font-mono leading-relaxed whitespace-pre-wrap break-words text-slate-200"
          >
            {markdown || '(Empty answer sheet — start writing or draw a table.)'}
          </pre>
        </div>
      ) : (
        <div
          ref={sheetRef}
          data-tour="desc-studio-canvas"
          onPointerDown={handleSheetPointerDown}
          className={`relative px-5 sm:px-8 py-6 bg-white ${
            isFullScreen ? 'min-h-[calc(100vh-260px)]' : 'min-h-[440px]'
          } ${drawBoxMode ? 'cursor-crosshair select-none bg-sky-50/20' : ''}`}
        >
          {/* Live Drawn Box Outline Preview */}
          {dragBox && (
            <div
              style={{
                left: `${Math.min(dragBox.startX, dragBox.currX)}px`,
                top: `${Math.min(dragBox.startY, dragBox.currY)}px`,
                width: `${Math.abs(dragBox.currX - dragBox.startX)}px`,
                height: `${Math.abs(dragBox.currY - dragBox.startY)}px`,
              }}
              className="pointer-events-none absolute z-30 border-2 border-dashed border-sky-600 bg-sky-100/20 rounded-xs"
            />
          )}

          <div className="max-w-4xl mx-auto space-y-2">
            {segments.map((seg, idx) =>
              seg.type === 'rich_text' ? (
                <RichTextFlowBlock
                  key={seg.id}
                  segment={seg}
                  isFirst={idx === 0}
                  onFocusBlock={(el) => {
                    activeTextElRef.current = el;
                    activeSegmentIdxRef.current = idx;
                    activeTableCellRef.current = null;
                  }}
                  onHtmlChange={(nextHtml) => {
                    onChange(
                      segments.map((s) =>
                        s.id === seg.id ? { ...seg, html: nextHtml } : s,
                      ),
                    );
                  }}
                />
              ) : (
                <DrawableTableBlock
                  key={seg.id}
                  table={seg}
                  onFocusCell={(meta) => {
                    activeSegmentIdxRef.current = idx;
                    activeTableCellRef.current = meta;
                  }}
                  onChange={(nextTbl) => {
                    onChange(segments.map((s) => (s.id === seg.id ? nextTbl : s)));
                  }}
                  onDelete={() => handleDeleteSegment(seg.id)}
                />
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
};
