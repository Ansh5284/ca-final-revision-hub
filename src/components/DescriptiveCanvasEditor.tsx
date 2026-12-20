import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  CheckCircle2,
  Columns3,
  Eye,
  Heading2,
  PenLine,
  Pilcrow,
  Plus,
  Rows3,
  Sigma,
  Table2,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  addTableColumn,
  addTableRow,
  computeColumnSum,
  computeJournalTotals,
  countCanvasWords,
  createHeadingBlock,
  createParagraphBlock,
  createTableBlock,
  parseNumericCell,
  removeTableColumn,
  removeTableRow,
  updateTableCell,
  type AnswerCanvasBlock,
  type AnswerTableBlock,
  type AnswerTableTemplate,
} from '../utils/descriptiveCanvas';
import { formatExamNumber } from '../utils/descriptiveCalc';

export type ActiveCanvasTarget =
  | { kind: 'paragraph'; blockId: string; selectionStart: number | null; selectionEnd: number | null }
  | { kind: 'heading'; blockId: string }
  | { kind: 'cell'; blockId: string; rowIndex: number; colIndex: number };

interface DescriptiveCanvasEditorProps {
  blocks: AnswerCanvasBlock[];
  onChangeBlocks: (next: AnswerCanvasBlock[]) => void;
  activeTarget: ActiveCanvasTarget | null;
  onChangeActiveTarget: (target: ActiveCanvasTarget | null) => void;
}

export const DescriptiveCanvasEditor: React.FC<DescriptiveCanvasEditorProps> = ({
  blocks,
  onChangeBlocks,
  activeTarget,
  onChangeActiveTarget,
}) => {
  const [previewMode, setPreviewMode] = useState(false);
  const [tableMenuOpen, setTableMenuOpen] = useState(false);
  const [customRows, setCustomRows] = useState(3);
  const [customCols, setCustomCols] = useState(3);

  const wordCount = countCanvasWords(blocks);

  const handleAddBlock = (block: AnswerCanvasBlock) => {
    onChangeBlocks([...blocks, block]);
    if (block.type === 'paragraph') {
      onChangeActiveTarget({
        kind: 'paragraph',
        blockId: block.id,
        selectionStart: 0,
        selectionEnd: 0,
      });
    } else if (block.type === 'table') {
      onChangeActiveTarget({ kind: 'cell', blockId: block.id, rowIndex: 0, colIndex: 0 });
    }
  };

  const handleInsertTemplateTable = (template: AnswerTableTemplate) => {
    const tbl =
      template === 'custom'
        ? createTableBlock('custom', { cols: customCols, rows: customRows })
        : createTableBlock(template);
    handleAddBlock(tbl);
    setTableMenuOpen(false);
  };

  const handleMoveBlock = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= blocks.length) return;
    const copy = [...blocks];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    onChangeBlocks(copy);
  };

  const handleDeleteBlock = (blockId: string) => {
    if (blocks.length <= 1) return;
    onChangeBlocks(blocks.filter((b) => b.id !== blockId));
    if (activeTarget?.blockId === blockId) {
      onChangeActiveTarget(null);
    }
  };

  const handleUpdateBlock = (blockId: string, updater: (b: AnswerCanvasBlock) => AnswerCanvasBlock) => {
    onChangeBlocks(blocks.map((b) => (b.id === blockId ? updater(b) : b)));
  };

  const handleAutoSumTable = (table: AnswerTableBlock) => {
    const totalRow = table.headers.map((_, colIdx) => {
      if (colIdx === 0) return 'Total';
      const hasAnyNumeric = table.rows.some((r) => {
        const first = (r[0] || '').trim().toLowerCase();
        if (first.startsWith('total')) return false;
        return parseNumericCell(r[colIdx] || '') !== null;
      });
      if (!hasAnyNumeric) return '';
      return formatExamNumber(computeColumnSum(table, colIdx), 2);
    });

    const existingTotalIdx = table.rows.findIndex((r) =>
      (r[0] || '').trim().toLowerCase().startsWith('total'),
    );

    const nextRows =
      existingTotalIdx >= 0
        ? table.rows.map((r, idx) => (idx === existingTotalIdx ? totalRow : r))
        : [...table.rows, totalRow];

    handleUpdateBlock(table.id, () => ({ ...table, rows: nextRows }));
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Canvas Presentation Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleAddBlock(createHeadingBlock('Working Note'))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <Heading2 className="w-3.5 h-3.5 text-slate-500" />
            + Heading
          </button>
          <button
            type="button"
            onClick={() => handleAddBlock(createParagraphBlock(''))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <Pilcrow className="w-3.5 h-3.5 text-slate-500" />
            + Paragraph
          </button>

          {/* Table Inserter Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setTableMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-800 whitespace-nowrap cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5" />
              + Insert Table
            </button>

            {tableMenuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-64 rounded-xl border border-slate-200 bg-white shadow-lg p-2 z-30 space-y-1">
                <button
                  type="button"
                  onClick={() => handleInsertTemplateTable('particulars')}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 text-xs cursor-pointer"
                >
                  <div className="font-semibold text-slate-900">Particulars & Amount</div>
                  <div className="text-slate-500">Standard computation / statement table</div>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertTemplateTable('journal')}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 text-xs cursor-pointer"
                >
                  <div className="font-semibold text-slate-900">Journal Entries (Dr / Cr)</div>
                  <div className="text-slate-500">With live Debit = Credit balance check</div>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertTemplateTable('schedule')}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 text-xs cursor-pointer"
                >
                  <div className="font-semibold text-slate-900">PV / Cash Flow Schedule</div>
                  <div className="text-slate-500">Year · Cash Flow · PVF · Present Value</div>
                </button>

                <div className="border-t border-slate-100 pt-2 px-2 pb-1 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-600">Custom Table</div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={2}
                      max={15}
                      value={customRows}
                      onChange={(e) => setCustomRows(Math.max(2, Math.min(15, Number(e.target.value) || 2)))}
                      aria-label="Custom table rows"
                      className="w-14 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                    <span className="text-xs text-slate-500">rows ×</span>
                    <input
                      type="number"
                      min={2}
                      max={8}
                      value={customCols}
                      onChange={(e) => setCustomCols(Math.max(2, Math.min(8, Number(e.target.value) || 2)))}
                      aria-label="Custom table columns"
                      className="w-14 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                    <span className="text-xs text-slate-500">cols</span>
                    <button
                      type="button"
                      onClick={() => handleInsertTemplateTable('custom')}
                      className="ml-auto px-2 py-1 rounded bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setPreviewMode(false)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                !previewMode ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenLine className="w-3 h-3" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode(true)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                previewMode ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-3 h-3" />
              Preview
            </button>
          </div>
        </div>
      </div>

      {/* Canvas Workspace */}
      {previewMode ? (
        <div className="p-5 space-y-4 bg-white min-h-[340px]">
          {blocks.map((block) => {
            if (block.type === 'heading') {
              if (!block.text.trim()) return null;
              return (
                <h4
                  key={block.id}
                  className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-1"
                >
                  {block.text}
                </h4>
              );
            }
            if (block.type === 'paragraph') {
              if (!block.text.trim()) return null;
              return (
                <p
                  key={block.id}
                  className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap"
                >
                  {block.text}
                </p>
              );
            }
            const nonEmptyRows = block.rows.filter((r) => r.some((c) => c.trim().length > 0));
            return (
              <div key={block.id} className="space-y-1.5">
                {block.title.trim() && (
                  <div className="text-xs font-bold text-slate-800">{block.title}</div>
                )}
                <div className="overflow-x-auto border border-slate-300 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-800">
                      <tr>
                        {block.headers.map((h, i) => (
                          <th
                            key={i}
                            className={`px-3 py-2 border-b border-slate-300 font-semibold ${
                              block.alignments[i] === 'right' ? 'text-right' : 'text-left'
                            }`}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {nonEmptyRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={block.headers.length}
                            className="px-3 py-3 text-slate-400 text-center italic"
                          >
                            Empty table
                          </td>
                        </tr>
                      ) : (
                        nonEmptyRows.map((row, rIdx) => {
                          const isTotal = (row[0] || '').trim().toLowerCase().startsWith('total');
                          return (
                            <tr
                              key={rIdx}
                              className={isTotal ? 'bg-slate-50 font-bold text-slate-900' : ''}
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`px-3 py-2 ${
                                    block.alignments[cIdx] === 'right'
                                      ? 'text-right font-mono tabular-nums'
                                      : 'text-left'
                                  }`}
                                >
                                  {cell || '—'}
                                </td>
                              ))}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-4 space-y-3 bg-slate-50/40 min-h-[340px]">
          {blocks.map((block, index) => {
            const isBlockFocused = activeTarget?.blockId === block.id;
            return (
              <div
                key={block.id}
                className={`rounded-xl border bg-white transition-colors ${
                  isBlockFocused ? 'border-indigo-300 ring-1 ring-indigo-100' : 'border-slate-200'
                }`}
              >
                {/* Block Mini Header */}
                <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-semibold uppercase tracking-wider">
                    {block.type === 'heading'
                      ? 'Section Heading'
                      : block.type === 'paragraph'
                        ? 'Paragraph / Explanation'
                        : `Table · ${
                            block.template === 'journal'
                              ? 'Journal Entry'
                              : block.template === 'schedule'
                                ? 'PV Schedule'
                                : block.template === 'particulars'
                                  ? 'Computation'
                                  : 'Custom'
                          }`}
                  </span>
                  <div className="flex items-center gap-1">
                    {isBlockFocused && (
                      <span className="text-[11px] font-medium text-indigo-700 mr-1.5 inline-flex items-center gap-1">
                        <Calculator className="w-3 h-3" />
                        Insert target
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMoveBlock(index, -1)}
                      aria-label="Move block up"
                      className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === blocks.length - 1}
                      onClick={() => handleMoveBlock(index, 1)}
                      aria-label="Move block down"
                      className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={blocks.length <= 1}
                      onClick={() => handleDeleteBlock(block.id)}
                      aria-label="Remove block"
                      className="p-1 rounded hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Block Content */}
                {block.type === 'heading' && (
                  <div className="p-2.5">
                    <input
                      type="text"
                      value={block.text}
                      onFocus={() => onChangeActiveTarget({ kind: 'heading', blockId: block.id })}
                      onChange={(e) =>
                        handleUpdateBlock(block.id, () => ({ ...block, text: e.target.value }))
                      }
                      placeholder="e.g., Working Note 1: Computation of ROU Asset & Gain"
                      className="w-full text-sm font-bold text-slate-900 px-2 py-1 rounded border border-transparent focus:border-slate-300 focus:outline-none"
                    />
                  </div>
                )}

                {block.type === 'paragraph' && (
                  <div className="p-2.5">
                    <textarea
                      rows={4}
                      value={block.text}
                      onFocus={(e) =>
                        onChangeActiveTarget({
                          kind: 'paragraph',
                          blockId: block.id,
                          selectionStart: e.currentTarget.selectionStart,
                          selectionEnd: e.currentTarget.selectionEnd,
                        })
                      }
                      onSelect={(e) =>
                        onChangeActiveTarget({
                          kind: 'paragraph',
                          blockId: block.id,
                          selectionStart: e.currentTarget.selectionStart,
                          selectionEnd: e.currentTarget.selectionEnd,
                        })
                      }
                      onKeyUp={(e) =>
                        onChangeActiveTarget({
                          kind: 'paragraph',
                          blockId: block.id,
                          selectionStart: e.currentTarget.selectionStart,
                          selectionEnd: e.currentTarget.selectionEnd,
                        })
                      }
                      onChange={(e) => {
                        const target = e.currentTarget;
                        handleUpdateBlock(block.id, () => ({ ...block, text: target.value }));
                        onChangeActiveTarget({
                          kind: 'paragraph',
                          blockId: block.id,
                          selectionStart: target.selectionStart,
                          selectionEnd: target.selectionEnd,
                        });
                      }}
                      placeholder="State the applicable principle, apply facts of the case, and write your conclusion clearly. Click any Saved Variable on the right to insert calculated figures at your cursor."
                      className="w-full text-sm text-slate-800 leading-relaxed px-2 py-1.5 rounded border border-transparent focus:border-slate-200 focus:outline-none resize-y"
                    />
                  </div>
                )}

                {block.type === 'table' && (
                  <div className="p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        value={block.title}
                        onChange={(e) =>
                          handleUpdateBlock(block.id, () => ({ ...block, title: e.target.value }))
                        }
                        placeholder="Table title"
                        className="flex-1 min-w-[160px] text-xs font-bold text-slate-900 px-2 py-1 rounded border border-slate-200 focus:border-indigo-400 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleUpdateBlock(block.id, () => addTableRow(block))}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          <Rows3 className="w-3 h-3" />
                          + Row
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateBlock(block.id, () => addTableColumn(block))}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          <Columns3 className="w-3 h-3" />
                          + Col
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAutoSumTable(block)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-800 cursor-pointer"
                        >
                          <Sigma className="w-3 h-3" />
                          Auto-Sum
                        </button>
                      </div>
                    </div>

                    {/* Journal Entry Live Balance Strip */}
                    {block.template === 'journal' && (() => {
                      const totals = computeJournalTotals(block);
                      return (
                        <div
                          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-xs border ${
                            totals.isBalanced
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold">
                            {totals.isBalanced ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            )}
                            {totals.isBalanced
                              ? 'Journal Entry Balanced'
                              : `Out of balance by ${formatExamNumber(Math.abs(totals.difference), 2)}`}
                          </div>
                          <div className="font-mono tabular-nums text-[11px]">
                            Dr: {formatExamNumber(totals.debitTotal, 2)} · Cr:{' '}
                            {formatExamNumber(totals.creditTotal, 2)}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full table-fixed text-xs border-collapse">
                        <thead className="bg-slate-100">
                          <tr>
                            {block.headers.map((header, colIdx) => {
                              const headerLower = header.trim().toLowerCase();
                              const colWidthClass =
                                block.template === 'journal'
                                  ? colIdx === 0
                                    ? 'w-[50%]'
                                    : headerLower.includes('l.f')
                                      ? 'w-[12%]'
                                      : 'w-[17%]'
                                  : colIdx === 0
                                    ? 'w-[48%]'
                                    : '';
                              return (
                                <th
                                  key={colIdx}
                                  className={`p-1.5 border-b border-r last:border-r-0 border-slate-200 ${colWidthClass}`}
                                >
                                  <div className="flex items-center gap-1 min-w-0">
                                    <input
                                      type="text"
                                      size={1}
                                      value={header}
                                      onChange={(e) =>
                                        handleUpdateBlock(block.id, () => ({
                                          ...block,
                                          headers: block.headers.map((h, i) =>
                                            i === colIdx ? e.target.value : h,
                                          ),
                                        }))
                                      }
                                      className={`w-full min-w-0 bg-transparent font-semibold text-slate-800 focus:outline-none ${
                                        block.alignments[colIdx] === 'right'
                                          ? 'text-right'
                                          : 'text-left'
                                      }`}
                                    />
                                    {block.headers.length > 2 && colIdx > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleUpdateBlock(block.id, () =>
                                            removeTableColumn(block, colIdx),
                                          )
                                        }
                                        title="Remove column"
                                        className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </div>
                                </th>
                              );
                            })}
                            <th className="w-7 border-b border-slate-200" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {block.rows.map((row, rowIdx) => (
                            <tr key={rowIdx} className="hover:bg-slate-50/60">
                              {row.map((cell, colIdx) => {
                                const isCellActive =
                                  activeTarget?.kind === 'cell' &&
                                  activeTarget.blockId === block.id &&
                                  activeTarget.rowIndex === rowIdx &&
                                  activeTarget.colIndex === colIdx;
                                return (
                                  <td
                                    key={colIdx}
                                    className={`p-1 border-r border-slate-200 ${
                                      isCellActive ? 'bg-indigo-50/70' : ''
                                    }`}
                                  >
                                    <input
                                      type="text"
                                      size={1}
                                      value={cell}
                                      onFocus={() =>
                                        onChangeActiveTarget({
                                          kind: 'cell',
                                          blockId: block.id,
                                          rowIndex: rowIdx,
                                          colIndex: colIdx,
                                        })
                                      }
                                      onChange={(e) =>
                                        handleUpdateBlock(block.id, () =>
                                          updateTableCell(block, rowIdx, colIdx, e.target.value),
                                        )
                                      }
                                      placeholder={colIdx === 0 ? 'Particulars' : '0.00'}
                                      className={`w-full min-w-0 px-1.5 py-1 bg-transparent text-xs text-slate-900 focus:outline-none ${
                                        block.alignments[colIdx] === 'right'
                                          ? 'text-right font-mono tabular-nums'
                                          : 'text-left'
                                      }`}
                                    />
                                  </td>
                                );
                              })}
                              <td className="p-1 text-center">
                                {block.rows.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateBlock(block.id, () =>
                                        removeTableRow(block, rowIdx),
                                      )
                                    }
                                    aria-label="Remove row"
                                    className="text-slate-400 hover:text-rose-600 text-xs cursor-pointer"
                                  >
                                    ×
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleAddBlock(createParagraphBlock(''))}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add another paragraph
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
