/**
 * Pure Structured Answer Canvas State & Table Presentation Helpers.
 * Supports Heading blocks, Structured Paragraph blocks, and Spreadsheet/Accounting Table blocks
 * (Particulars & Amount, Journal Entries with live Dr/Cr balance verification, Discounting Schedules, Custom Tables).
 */

export type AnswerTableTemplate = 'particulars' | 'journal' | 'schedule' | 'custom';

export interface AnswerHeadingBlock {
  id: string;
  type: 'heading';
  text: string;
}

export interface AnswerParagraphBlock {
  id: string;
  type: 'paragraph';
  text: string;
}

export interface AnswerTableBlock {
  id: string;
  type: 'table';
  title: string;
  template: AnswerTableTemplate;
  headers: string[];
  alignments: Array<'left' | 'right'>;
  rows: string[][];
}

export type AnswerCanvasBlock = AnswerHeadingBlock | AnswerParagraphBlock | AnswerTableBlock;

function nextBlockId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createHeadingBlock(text = 'Working Note 1'): AnswerHeadingBlock {
  return { id: nextBlockId('hdg'), type: 'heading', text };
}

export function createParagraphBlock(text = ''): AnswerParagraphBlock {
  return { id: nextBlockId('par'), type: 'paragraph', text };
}

export function createTableBlock(
  template: AnswerTableTemplate,
  custom?: { title?: string; cols?: number; rows?: number; headers?: string[]; initialRows?: string[][] },
): AnswerTableBlock {
  if (template === 'journal') {
    return {
      id: nextBlockId('tbl'),
      type: 'table',
      title: custom?.title || 'Journal Entries',
      template: 'journal',
      headers: ['Particulars', 'L.F.', 'Dr. (₹)', 'Cr. (₹)'],
      alignments: ['left', 'left', 'right', 'right'],
      rows: custom?.initialRows || [
        ['Cash / Bank A/c  Dr.', '', '', ''],
        ['    To Asset / Liability A/c', '', '', ''],
        ['(Being transaction recorded)', '', '', ''],
      ],
    };
  }

  if (template === 'schedule') {
    return {
      id: nextBlockId('tbl'),
      type: 'table',
      title: custom?.title || 'Present Value / Cash Flow Schedule',
      template: 'schedule',
      headers: custom?.headers || ['Year', 'Cash Flow (₹)', 'PVF', 'Present Value (₹)'],
      alignments: ['left', 'right', 'right', 'right'],
      rows: custom?.initialRows || [
        ['Year 1', '', '', ''],
        ['Year 2', '', '', ''],
        ['Total', '', '', ''],
      ],
    };
  }

  if (template === 'particulars') {
    return {
      id: nextBlockId('tbl'),
      type: 'table',
      title: custom?.title || 'Statement of Computation',
      template: 'particulars',
      headers: ['Particulars', 'Working / Note', 'Amount (₹)'],
      alignments: ['left', 'left', 'right'],
      rows: custom?.initialRows || [
        ['', '', ''],
        ['', '', ''],
        ['Total / Net Impact', '', ''],
      ],
    };
  }

  const colCount = Math.min(8, Math.max(2, custom?.cols || 3));
  const rowCount = Math.min(20, Math.max(2, custom?.rows || 3));
  const headers =
    custom?.headers && custom.headers.length === colCount
      ? [...custom.headers]
      : Array.from({ length: colCount }, (_, i) => (i === 0 ? 'Particulars' : `Column ${i + 1}`));
  const alignments: Array<'left' | 'right'> = headers.map((_, i) => (i === 0 ? 'left' : 'right'));
  const rows =
    custom?.initialRows ||
    Array.from({ length: rowCount }, () => Array.from({ length: colCount }, () => ''));

  return {
    id: nextBlockId('tbl'),
    type: 'table',
    title: custom?.title || 'Computation Table',
    template: 'custom',
    headers,
    alignments,
    rows,
  };
}

export function createInitialAnswerBlocks(): AnswerCanvasBlock[] {
  return [
    createHeadingBlock('Provision / Principle & Analysis'),
    createParagraphBlock(''),
  ];
}

export function addTableRow(table: AnswerTableBlock): AnswerTableBlock {
  if (table.rows.length >= 30) return table;
  return {
    ...table,
    rows: [...table.rows, table.headers.map(() => '')],
  };
}

export function removeTableRow(table: AnswerTableBlock, rowIndex: number): AnswerTableBlock {
  if (table.rows.length <= 1) return table;
  return {
    ...table,
    rows: table.rows.filter((_, idx) => idx !== rowIndex),
  };
}

export function addTableColumn(table: AnswerTableBlock): AnswerTableBlock {
  if (table.headers.length >= 8) return table;
  const colIdx = table.headers.length + 1;
  return {
    ...table,
    headers: [...table.headers, `Col ${colIdx}`],
    alignments: [...table.alignments, 'right'],
    rows: table.rows.map((row) => [...row, '']),
  };
}

export function removeTableColumn(table: AnswerTableBlock, colIndex: number): AnswerTableBlock {
  if (table.headers.length <= 2) return table;
  return {
    ...table,
    headers: table.headers.filter((_, i) => i !== colIndex),
    alignments: table.alignments.filter((_, i) => i !== colIndex),
    rows: table.rows.map((row) => row.filter((_, i) => i !== colIndex)),
  };
}

export function updateTableCell(
  table: AnswerTableBlock,
  rowIndex: number,
  colIndex: number,
  value: string,
): AnswerTableBlock {
  return {
    ...table,
    rows: table.rows.map((row, rIdx) =>
      rIdx === rowIndex ? row.map((cell, cIdx) => (cIdx === colIndex ? value : cell)) : row,
    ),
  };
}

export function parseNumericCell(raw: string): number | null {
  const cleaned = raw
    .replace(/[₹$€£,\s]/g, '')
    .replace(/^\((.+)\)$/, '-$1')
    .trim();
  if (!cleaned || cleaned === '-') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function computeColumnSum(table: AnswerTableBlock, colIndex: number): number {
  let total = 0;
  for (let r = 0; r < table.rows.length; r++) {
    const firstCell = (table.rows[r][0] || '').trim().toLowerCase();
    // Skip an explicit "Total" summary row so auto-sum never double-counts
    if (firstCell.startsWith('total')) continue;
    const val = parseNumericCell(table.rows[r][colIndex] || '');
    if (val !== null) total += val;
  }
  return Number(total.toFixed(2));
}

export function computeJournalTotals(table: AnswerTableBlock): {
  debitTotal: number;
  creditTotal: number;
  isBalanced: boolean;
  difference: number;
} {
  if (table.template !== 'journal' || table.headers.length < 4) {
    return { debitTotal: 0, creditTotal: 0, isBalanced: true, difference: 0 };
  }
  const debitTotal = computeColumnSum(table, 2);
  const creditTotal = computeColumnSum(table, 3);
  const difference = Number((debitTotal - creditTotal).toFixed(2));
  return {
    debitTotal,
    creditTotal,
    isBalanced: Math.abs(difference) < 0.01,
    difference,
  };
}

export function insertTextAtCursor(
  original: string,
  insertion: string,
  selectionStart: number | null,
  selectionEnd: number | null,
): { nextText: string; nextCursor: number } {
  const start = selectionStart ?? original.length;
  const end = selectionEnd ?? start;
  const nextText = `${original.slice(0, start)}${insertion}${original.slice(end)}`;
  return { nextText, nextCursor: start + insertion.length };
}

/**
 * Serializes all structured Answer Canvas blocks (headings, paragraphs, and tables)
 * into clean Markdown prose + GitHub-flavored tables for both preview and AI evaluation.
 */
export function serializeCanvasToText(blocks: AnswerCanvasBlock[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    if (block.type === 'heading') {
      const clean = block.text.trim();
      if (clean) parts.push(`### ${clean}`);
    } else if (block.type === 'paragraph') {
      const clean = block.text.trim();
      if (clean) parts.push(clean);
    } else if (block.type === 'table') {
      const nonEmptyRows = block.rows.filter((row) => row.some((cell) => cell.trim().length > 0));
      if (nonEmptyRows.length === 0) continue;
      const lines: string[] = [];
      if (block.title.trim()) {
        lines.push(`**${block.title.trim()}**`);
      }
      const escapeCell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ').trim() || '—';
      lines.push(`| ${block.headers.map(escapeCell).join(' | ')} |`);
      lines.push(
        `| ${block.alignments.map((al) => (al === 'right' ? '---:' : '---')).join(' | ')} |`,
      );
      for (const row of nonEmptyRows) {
        lines.push(`| ${row.map(escapeCell).join(' | ')} |`);
      }
      parts.push(lines.join('\n'));
    }
  }

  return parts.join('\n\n').trim();
}

export function countCanvasWords(blocks: AnswerCanvasBlock[]): number {
  const text = serializeCanvasToText(blocks)
    .replace(/[|#*—-]+/g, ' ')
    .trim();
  if (!text) return 0;
  return text.split(/\s+/).length;
}
