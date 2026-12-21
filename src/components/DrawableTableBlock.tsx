import React, { useEffect, useRef, useState } from 'react';
import { Columns, Plus, Rows, Trash2 } from 'lucide-react';
import {
  advanceTableCellOnTab,
  appendTableColumn,
  appendTableRow,
  removeTableColumn,
  removeTableRow,
  resizeTableColumn,
  resizeTableRow,
  splitTableColumnAtFraction,
  splitTableRowAtFraction,
  type DrawableTableSegment,
} from '../utils/descriptiveCanvas';

interface DrawableTableBlockProps {
  table: DrawableTableSegment;
  onChange: (next: DrawableTableSegment) => void;
  onDelete: () => void;
  onFocusCell: (cellMeta: { tableId: string; rowIdx: number; colIdx: number }) => void;
}

type EdgePreview =
  | { axis: 'vertical'; fraction: number }
  | { axis: 'horizontal'; fraction: number }
  | null;

type EdgeDrawSession =
  | { axis: 'vertical'; fraction: number; startY: number; currentY: number }
  | { axis: 'horizontal'; fraction: number; startX: number; currentX: number }
  | null;

export const DrawableTableBlock: React.FC<DrawableTableBlockProps> = ({
  table,
  onChange,
  onDelete,
  onFocusCell,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const pendingFocusRef = useRef<{ row: number; col: number } | null>(null);

  const [edgePreview, setEdgePreview] = useState<EdgePreview>(null);
  const [drawSession, setDrawSession] = useState<EdgeDrawSession>(null);

  // Focus newly added cell after Tab auto-append row renders
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    const key = `${pending.row}:${pending.col}`;
    const el = cellRefs.current.get(key);
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [table.rows.length, table.colWidths.length]);

  const focusCellNow = (row: number, col: number) => {
    const el = cellRefs.current.get(`${row}:${col}`);
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    } else {
      pendingFocusRef.current = { row, col };
    }
  };

  // Edge-to-edge line drawing pointer handlers (vertical split from top/bottom edge, horizontal split from left/right edge)
  useEffect(() => {
    if (!drawSession) return;

    const onPointerMove = (e: PointerEvent) => {
      const box = wrapperRef.current?.getBoundingClientRect();
      if (!box) return;
      if (drawSession.axis === 'vertical') {
        setDrawSession((prev) =>
          prev && prev.axis === 'vertical'
            ? { ...prev, currentY: Math.max(0, Math.min(box.height, e.clientY - box.top)) }
            : prev,
        );
      } else {
        setDrawSession((prev) =>
          prev && prev.axis === 'horizontal'
            ? { ...prev, currentX: Math.max(0, Math.min(box.width, e.clientX - box.left)) }
            : prev,
        );
      }
    };

    const onPointerUp = () => {
      if (drawSession.axis === 'vertical') {
        onChange(splitTableColumnAtFraction(table, drawSession.fraction));
      } else {
        onChange(splitTableRowAtFraction(table, drawSession.fraction));
      }
      setDrawSession(null);
      setEdgePreview(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [drawSession, onChange, table]);

  const startColumnResize = (colIdx: number, startClientX: number) => {
    const boxWidth = wrapperRef.current?.getBoundingClientRect().width || 600;
    let lastX = startClientX;
    let latestTable = table;

    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      const deltaPct = (dx / boxWidth) * 100;
      latestTable = resizeTableColumn(latestTable, colIdx, deltaPct);
      onChange(latestTable);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startRowResize = (rowIdx: number, startClientY: number) => {
    const startH = table.rowHeights[rowIdx] || 40;
    let latestTable = table;

    const onMove = (e: PointerEvent) => {
      const dy = e.clientY - startClientY;
      latestTable = resizeTableRow(latestTable, rowIdx, startH + dy);
      onChange(latestTable);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleHorizontalEdgeHover = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = wrapperRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const fraction = Math.min(0.95, Math.max(0.05, (e.clientX - box.left) / box.width));
    setEdgePreview({ axis: 'vertical', fraction });
  };

  const handleHorizontalEdgeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const box = wrapperRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const fraction = Math.min(0.95, Math.max(0.05, (e.clientX - box.left) / box.width));
    const localY = Math.max(0, Math.min(box.height, e.clientY - box.top));
    setDrawSession({ axis: 'vertical', fraction, startY: localY, currentY: localY });
  };

  const handleVerticalEdgeHover = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = wrapperRef.current?.getBoundingClientRect();
    if (!box || box.height <= 0) return;
    const fraction = Math.min(0.95, Math.max(0.05, (e.clientY - box.top) / box.height));
    setEdgePreview({ axis: 'horizontal', fraction });
  };

  const handleVerticalEdgeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const box = wrapperRef.current?.getBoundingClientRect();
    if (!box || box.height <= 0) return;
    const fraction = Math.min(0.95, Math.max(0.05, (e.clientY - box.top) / box.height));
    const localX = Math.max(0, Math.min(box.width, e.clientX - box.left));
    setDrawSession({ axis: 'horizontal', fraction, startX: localX, currentX: localX });
  };

  const handleCellChange = (rowIdx: number, colIdx: number, value: string) => {
    const nextRows = table.rows.map((r, ri) =>
      ri === rowIdx ? r.map((c, ci) => (ci === colIdx ? value : c)) : r,
    );
    onChange({ ...table, rows: nextRows });
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    rowIdx: number,
    colIdx: number,
  ) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const res = advanceTableCellOnTab(table, rowIdx, colIdx, e.shiftKey);
      if (res.addedRow) {
        pendingFocusRef.current = { row: res.nextRow, col: res.nextCol };
        onChange(res.nextTable);
      } else {
        focusCellNow(res.nextRow, res.nextCol);
      }
    }
  };

  return (
    <div className="group relative my-4" data-testid="drawable-table-block">
      {/* Subtle Hover Actions Bar */}
      <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px] text-slate-500">
        <span className="hidden sm:inline opacity-70 group-hover:opacity-100 transition-opacity truncate">
          Tip: Hover top/side edge &amp; drag across to draw column/row lines · Tab on last cell
          adds a row
        </span>
        <span className="sm:hidden text-[11px] text-slate-400">Table</span>
        <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity shrink-0">
          <button
            type="button"
            onClick={() => onChange(appendTableRow(table))}
            className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <Rows className="w-3 h-3" /> +Row
          </button>
          <button
            type="button"
            onClick={() => onChange(appendTableColumn(table))}
            className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <Columns className="w-3 h-3" /> +Col
          </button>
          {table.rows.length > 1 && (
            <button
              type="button"
              title="Remove last row"
              onClick={() => onChange(removeTableRow(table, table.rows.length - 1))}
              className="px-1.5 py-0.5 text-slate-500 hover:text-rose-600 rounded cursor-pointer"
            >
              −Row
            </button>
          )}
          {table.colWidths.length > 1 && (
            <button
              type="button"
              title="Remove last column"
              onClick={() => onChange(removeTableColumn(table, table.colWidths.length - 1))}
              className="px-1.5 py-0.5 text-slate-500 hover:text-rose-600 rounded cursor-pointer"
            >
              −Col
            </button>
          )}
          <button
            type="button"
            aria-label="Delete table"
            onClick={onDelete}
            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Drawable Table Surface with Interactive Edge-Split Strips */}
      <div
        ref={wrapperRef}
        className="relative border border-slate-400 bg-white rounded-sm overflow-visible"
      >
        {/* TOP edge line-drawing zone (click or drag down to split column) */}
        <div
          role="button"
          tabIndex={-1}
          aria-label="Draw vertical column divider from top edge"
          title="Click or drag down from top edge to draw a column line"
          onPointerMove={handleHorizontalEdgeHover}
          onPointerLeave={() => !drawSession && setEdgePreview(null)}
          onPointerDown={handleHorizontalEdgeDown}
          className="absolute -top-2 left-2 right-2 h-3.5 z-20 cursor-crosshair"
        />

        {/* BOTTOM edge line-drawing zone */}
        <div
          role="button"
          tabIndex={-1}
          aria-label="Draw vertical column divider from bottom edge"
          title="Click or drag up from bottom edge to draw a column line"
          onPointerMove={handleHorizontalEdgeHover}
          onPointerLeave={() => !drawSession && setEdgePreview(null)}
          onPointerDown={handleHorizontalEdgeDown}
          className="absolute -bottom-2 left-2 right-2 h-3.5 z-20 cursor-crosshair"
        />

        {/* LEFT edge line-drawing zone (click or drag across to split row) */}
        <div
          role="button"
          tabIndex={-1}
          aria-label="Draw horizontal row divider from left edge"
          title="Click or drag across from left edge to draw a row line"
          onPointerMove={handleVerticalEdgeHover}
          onPointerLeave={() => !drawSession && setEdgePreview(null)}
          onPointerDown={handleVerticalEdgeDown}
          className="absolute -left-2 top-2 bottom-2 w-3.5 z-20 cursor-crosshair"
        />

        {/* RIGHT edge line-drawing zone */}
        <div
          role="button"
          tabIndex={-1}
          aria-label="Draw horizontal row divider from right edge"
          title="Click or drag across from right edge to draw a row line"
          onPointerMove={handleVerticalEdgeHover}
          onPointerLeave={() => !drawSession && setEdgePreview(null)}
          onPointerDown={handleVerticalEdgeDown}
          className="absolute -right-2 top-2 bottom-2 w-3.5 z-20 cursor-crosshair"
        />

        {/* Live Dashed Edge-Split Preview Guide */}
        {(edgePreview || drawSession) && (
          <div className="pointer-events-none absolute inset-0 z-30">
            {(drawSession?.axis === 'vertical' || edgePreview?.axis === 'vertical') && (
              <div
                style={{
                  left: `${((drawSession?.axis === 'vertical' ? drawSession.fraction : edgePreview?.fraction) || 0.5) * 100}%`,
                }}
                className="absolute top-0 bottom-0 -ml-px border-l-2 border-dashed border-sky-500"
              >
                <span className="absolute -top-2 -left-2 w-4 h-4 rounded-full bg-sky-600 text-white flex items-center justify-center shadow">
                  <Plus className="w-2.5 h-2.5" />
                </span>
              </div>
            )}
            {(drawSession?.axis === 'horizontal' || edgePreview?.axis === 'horizontal') && (
              <div
                style={{
                  top: `${((drawSession?.axis === 'horizontal' ? drawSession.fraction : edgePreview?.fraction) || 0.5) * 100}%`,
                }}
                className="absolute left-0 right-0 -mt-px border-t-2 border-dashed border-sky-500"
              >
                <span className="absolute -left-2 -top-2 w-4 h-4 rounded-full bg-sky-600 text-white flex items-center justify-center shadow">
                  <Plus className="w-2.5 h-2.5" />
                </span>
              </div>
            )}
          </div>
        )}

        {/* Table Grid */}
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            {table.colWidths.map((w, idx) => (
              <col key={idx} style={{ width: `${w}%` }} />
            ))}
          </colgroup>
          <tbody>
            {table.rows.map((row, rowIdx) => {
              const rowH = table.rowHeights[rowIdx] || 40;
              const isHeaderRow = rowIdx === 0 && table.rows.length > 1;
              return (
                <tr
                  key={rowIdx}
                  style={{ height: `${rowH}px` }}
                  className={isHeaderRow ? 'bg-slate-50/90' : 'bg-white'}
                >
                  {row.map((cellVal, colIdx) => (
                    <td
                      key={colIdx}
                      className="relative border border-slate-300 p-0 align-top"
                    >
                      <textarea
                        ref={(el) => {
                          const key = `${rowIdx}:${colIdx}`;
                          if (el) cellRefs.current.set(key, el);
                          else cellRefs.current.delete(key);
                        }}
                        aria-label={`Table row ${rowIdx + 1} column ${colIdx + 1}`}
                        rows={1}
                        value={cellVal}
                        onFocus={() => onFocusCell({ tableId: table.id, rowIdx, colIdx })}
                        onChange={(e) => handleCellChange(rowIdx, colIdx, e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                        placeholder={
                          isHeaderRow
                            ? colIdx === 0
                              ? 'Particulars'
                              : `Column ${colIdx + 1}`
                            : ''
                        }
                        style={{ minHeight: `${rowH}px` }}
                        className={`w-full h-full px-2.5 py-2 bg-transparent resize-none outline-none text-sm leading-snug focus:bg-sky-50/40 ${
                          isHeaderRow
                            ? 'font-semibold text-slate-900 placeholder:text-slate-400'
                            : 'text-slate-800 font-normal'
                        }`}
                      />

                      {/* Column Width Resize Handle (between colIdx and colIdx + 1) */}
                      {colIdx < table.colWidths.length - 1 && (
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          title="Drag to resize column width"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            startColumnResize(colIdx, e.clientX);
                          }}
                          className="absolute top-0 bottom-0 -right-1 w-2 z-10 cursor-col-resize hover:bg-sky-400/50 transition-colors"
                        />
                      )}

                      {/* Row Height Resize Handle (bottom border of rowIdx) */}
                      {colIdx === 0 && (
                        <div
                          role="separator"
                          aria-orientation="horizontal"
                          title="Drag to resize row height"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            startRowResize(rowIdx, e.clientY);
                          }}
                          className="absolute left-0 right-0 -bottom-1 h-2 z-10 cursor-row-resize hover:bg-sky-400/50 transition-colors"
                        />
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
