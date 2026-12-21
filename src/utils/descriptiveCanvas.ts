/**
 * Pure Answer Sheet Canvas & Freehand Drawable Table Engine.
 * Zero preloaded bloat templates, zero separate heading/paragraph cards.
 * Supports rich text (bold/italic/underline/lists) + Ctrl+T / Ctrl+Drag hand-drawn tables
 * with edge-to-edge line splitting, resizable column widths & row heights, Tab auto-row-append,
 * clean Markdown serialization, and per-question local autosave.
 */

export interface RichTextSegment {
  id: string;
  type: 'rich_text';
  html: string;
}

export interface DrawableTableSegment {
  id: string;
  type: 'table';
  /** Percentage widths summing to ~100 */
  colWidths: number[];
  /** Pixel heights per row (min 36px) */
  rowHeights: number[];
  /** Row-major 2D matrix of cell values (row 0 becomes Markdown header when >= 2 rows) */
  rows: string[][];
}

export type SheetSegment = RichTextSegment | DrawableTableSegment;

/** Alias kept for encrypted vault payload backward compatibility */
export type AnswerCanvasBlock = SheetSegment;

export interface AnswerSheetPage {
  questionId: string;
  segments: SheetSegment[];
  updatedAt: string;
}

const DRAFT_STORAGE_PREFIX = 'ca_final_desc_sheet_v2__';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createRichTextSegment(html = ''): RichTextSegment {
  return { id: makeId('txt'), type: 'rich_text', html };
}

export function createBlankTable(rowsCount = 2, colsCount = 3): DrawableTableSegment {
  const safeRows = Math.min(20, Math.max(1, Math.floor(rowsCount)));
  const safeCols = Math.min(10, Math.max(1, Math.floor(colsCount)));
  const equalWidth = Number((100 / safeCols).toFixed(2));
  const colWidths = Array.from({ length: safeCols }, () => equalWidth);
  // Normalize sum to exactly 100
  const sum = colWidths.reduce((a, b) => a + b, 0);
  colWidths[colWidths.length - 1] = Number((colWidths[colWidths.length - 1] + (100 - sum)).toFixed(2));

  const rowHeights = Array.from({ length: safeRows }, () => 40);
  const rows = Array.from({ length: safeRows }, () => Array.from({ length: safeCols }, () => ''));

  return {
    id: makeId('tbl'),
    type: 'table',
    colWidths,
    rowHeights,
    rows,
  };
}

export function createEmptyAnswerPage(questionId: string): AnswerSheetPage {
  return {
    questionId,
    segments: [createRichTextSegment('')],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Ensures there is always a rich_text segment after any table and at least one segment on the page,
 * so the student can seamlessly keep writing above and below every drawn table.
 */
export function normalizeSheetSegments(segments: SheetSegment[]): SheetSegment[] {
  if (!Array.isArray(segments) || segments.length === 0) {
    return [createRichTextSegment('')];
  }
  const normalized: SheetSegment[] = [];
  for (const seg of segments) {
    normalized.push(seg);
  }
  if (normalized[normalized.length - 1].type !== 'rich_text') {
    normalized.push(createRichTextSegment(''));
  }
  return normalized;
}

/**
 * Inserts a new table right after the specified segment index (or at end) and ensures a writing segment below it.
 */
export function insertTableIntoSegments(
  segments: SheetSegment[],
  table: DrawableTableSegment,
  afterIndex?: number,
): SheetSegment[] {
  const base = segments.length > 0 ? [...segments] : [createRichTextSegment('')];
  const insertAt =
    typeof afterIndex === 'number' && afterIndex >= 0 && afterIndex < base.length
      ? afterIndex + 1
      : base.length;
  base.splice(insertAt, 0, table);
  // Guarantee a rich_text area immediately following the inserted table if none exists there
  if (!base[insertAt + 1] || base[insertAt + 1].type !== 'rich_text') {
    base.splice(insertAt + 1, 0, createRichTextSegment(''));
  }
  return base;
}

/**
 * Splits a table vertically along a drawn edge-to-edge line at xFraction in (0.04, 0.96).
 * Preserves existing cell values and recalculates proportional column widths.
 */
export function splitTableColumnAtFraction(
  table: DrawableTableSegment,
  xFraction: number,
): DrawableTableSegment {
  if (table.colWidths.length >= 10) return table;
  const targetPct = Math.min(96, Math.max(4, xFraction * 100));

  let cumulative = 0;
  let splitColIdx = table.colWidths.length - 1;
  let offsetInsideCol = 0;

  for (let i = 0; i < table.colWidths.length; i++) {
    const w = table.colWidths[i];
    if (targetPct <= cumulative + w || i === table.colWidths.length - 1) {
      splitColIdx = i;
      offsetInsideCol = targetPct - cumulative;
      break;
    }
    cumulative += w;
  }

  const colW = table.colWidths[splitColIdx];
  const minW = Math.min(8, colW / 2.2);
  const leftW = Number(Math.min(colW - minW, Math.max(minW, offsetInsideCol)).toFixed(2));
  const rightW = Number((colW - leftW).toFixed(2));
  if (leftW <= 1 || rightW <= 1) return table;

  const nextWidths = [...table.colWidths];
  nextWidths.splice(splitColIdx, 1, leftW, rightW);

  const nextRows = table.rows.map((row) => {
    const copy = [...row];
    copy.splice(splitColIdx + 1, 0, '');
    return copy;
  });

  return {
    ...table,
    colWidths: nextWidths,
    rows: nextRows,
  };
}

/**
 * Splits a table horizontally along a drawn edge-to-edge line at yFraction in (0.04, 0.96).
 */
export function splitTableRowAtFraction(
  table: DrawableTableSegment,
  yFraction: number,
): DrawableTableSegment {
  if (table.rows.length >= 25) return table;
  const totalHeight = table.rowHeights.reduce((a, b) => a + b, 0) || table.rows.length * 40;
  const targetPx = Math.min(totalHeight - 8, Math.max(8, yFraction * totalHeight));

  let cumulative = 0;
  let splitRowIdx = table.rowHeights.length - 1;
  let offsetInsideRow = 0;

  for (let i = 0; i < table.rowHeights.length; i++) {
    const h = table.rowHeights[i];
    if (targetPx <= cumulative + h || i === table.rowHeights.length - 1) {
      splitRowIdx = i;
      offsetInsideRow = targetPx - cumulative;
      break;
    }
    cumulative += h;
  }

  const origH = table.rowHeights[splitRowIdx];
  const topH = Math.max(36, Math.round(offsetInsideRow));
  const bottomH = Math.max(36, Math.round(origH - offsetInsideRow));

  const nextHeights = [...table.rowHeights];
  nextHeights.splice(splitRowIdx, 1, topH, bottomH);

  const cols = table.colWidths.length;
  const nextRows = [...table.rows];
  nextRows.splice(splitRowIdx + 1, 0, Array.from({ length: cols }, () => ''));

  return {
    ...table,
    rowHeights: nextHeights,
    rows: nextRows,
  };
}

/**
 * Resizes the border between column `colIdx` and `colIdx + 1` by `deltaPct`.
 */
export function resizeTableColumn(
  table: DrawableTableSegment,
  colIdx: number,
  deltaPct: number,
): DrawableTableSegment {
  if (colIdx < 0 || colIdx >= table.colWidths.length - 1) return table;
  const MIN_COL_PCT = 8;
  const left = table.colWidths[colIdx];
  const right = table.colWidths[colIdx + 1];
  const combined = left + right;
  const nextLeft = Math.min(combined - MIN_COL_PCT, Math.max(MIN_COL_PCT, left + deltaPct));
  const nextRight = combined - nextLeft;

  const nextWidths = [...table.colWidths];
  nextWidths[colIdx] = Number(nextLeft.toFixed(2));
  nextWidths[colIdx + 1] = Number(nextRight.toFixed(2));
  return { ...table, colWidths: nextWidths };
}

/**
 * Resizes a single row's height in pixels (clamped to 34px..280px).
 */
export function resizeTableRow(
  table: DrawableTableSegment,
  rowIdx: number,
  nextHeightPx: number,
): DrawableTableSegment {
  if (rowIdx < 0 || rowIdx >= table.rowHeights.length) return table;
  const clamped = Math.min(280, Math.max(34, Math.round(nextHeightPx)));
  const nextHeights = [...table.rowHeights];
  nextHeights[rowIdx] = clamped;
  return { ...table, rowHeights: nextHeights };
}

export function appendTableRow(table: DrawableTableSegment): DrawableTableSegment {
  const cols = table.colWidths.length;
  return {
    ...table,
    rowHeights: [...table.rowHeights, 40],
    rows: [...table.rows, Array.from({ length: cols }, () => '')],
  };
}

export function appendTableColumn(table: DrawableTableSegment): DrawableTableSegment {
  if (table.colWidths.length >= 10) return table;
  const nextCount = table.colWidths.length + 1;
  const scale = (nextCount - 1) / nextCount;
  const nextWidths = table.colWidths.map((w) => Number((w * scale).toFixed(2)));
  const addedW = Number((100 - nextWidths.reduce((a, b) => a + b, 0)).toFixed(2));
  nextWidths.push(Math.max(8, addedW));
  return {
    ...table,
    colWidths: nextWidths,
    rows: table.rows.map((r) => [...r, '']),
  };
}

export function removeTableRow(table: DrawableTableSegment, rowIdx: number): DrawableTableSegment {
  if (table.rows.length <= 1) return table;
  return {
    ...table,
    rowHeights: table.rowHeights.filter((_, idx) => idx !== rowIdx),
    rows: table.rows.filter((_, idx) => idx !== rowIdx),
  };
}

export function removeTableColumn(
  table: DrawableTableSegment,
  colIdx: number,
): DrawableTableSegment {
  if (table.colWidths.length <= 1) return table;
  const remaining = table.colWidths.filter((_, idx) => idx !== colIdx);
  const sum = remaining.reduce((a, b) => a + b, 0) || 100;
  const normalized = remaining.map((w) => Number(((w / sum) * 100).toFixed(2)));
  const diff = Number((100 - normalized.reduce((a, b) => a + b, 0)).toFixed(2));
  normalized[normalized.length - 1] = Number((normalized[normalized.length - 1] + diff).toFixed(2));
  return {
    ...table,
    colWidths: normalized,
    rows: table.rows.map((r) => r.filter((_, idx) => idx !== colIdx)),
  };
}

/**
 * Handles Tab / Shift+Tab cell navigation inside a drawable table.
 * Pressing Tab on the last cell of the last row automatically appends a new row and focuses its first cell.
 */
export function advanceTableCellOnTab(
  table: DrawableTableSegment,
  rowIdx: number,
  colIdx: number,
  shiftKey: boolean,
): {
  nextTable: DrawableTableSegment;
  nextRow: number;
  nextCol: number;
  addedRow: boolean;
} {
  const numRows = table.rows.length;
  const numCols = table.colWidths.length;

  if (shiftKey) {
    if (colIdx > 0) {
      return { nextTable: table, nextRow: rowIdx, nextCol: colIdx - 1, addedRow: false };
    }
    if (rowIdx > 0) {
      return { nextTable: table, nextRow: rowIdx - 1, nextCol: numCols - 1, addedRow: false };
    }
    return { nextTable: table, nextRow: 0, nextCol: 0, addedRow: false };
  }

  // Forward Tab
  if (colIdx < numCols - 1) {
    return { nextTable: table, nextRow: rowIdx, nextCol: colIdx + 1, addedRow: false };
  }
  if (rowIdx < numRows - 1) {
    return { nextTable: table, nextRow: rowIdx + 1, nextCol: 0, addedRow: false };
  }

  // Last cell of last row -> auto-append a new row!
  const nextTable = appendTableRow(table);
  return {
    nextTable,
    nextRow: numRows,
    nextCol: 0,
    addedRow: true,
  };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Converts clean rich-text HTML (bold, italic, underline, lists, line breaks) into clean Markdown.
 */
export function richHtmlToMarkdown(html: string): string {
  if (!html || !html.trim()) return '';
  let md = html;

  // Normalize line breaks from contentEditable divs/paragraphs
  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<\/(?:div|p|h[1-6])>\s*<(?:div|p|h[1-6])[^>]*>/gi, '\n');
  md = md.replace(/<(?:div|p|h[1-6])[^>]*>/gi, '\n');
  md = md.replace(/<\/(?:div|p|h[1-6])>/gi, '');

  // Lists
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `\n- ${inner.trim()}`);
  md = md.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');

  // Inline formatting: Bold, Italic, Underline
  md = md.replace(/<(?:b|strong)[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, (_m, inner: string) => {
    const clean = inner.trim();
    return clean ? `**${clean}**` : '';
  });
  md = md.replace(/<(?:i|em)[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, (_m, inner: string) => {
    const clean = inner.trim();
    return clean ? `*${clean}*` : '';
  });
  md = md.replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, (_m, inner: string) => {
    const clean = inner.trim();
    return clean ? `<u>${clean}</u>` : '';
  });

  // Preserve <u>...</u> while stripping all other raw HTML tags
  md = md.replace(/<(?!\/?u>)[^>]+>/gi, '');
  md = decodeHtmlEntities(md);
  md = md.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return md;
}

/**
 * Serializes a DrawableTableSegment into a clean GitHub-Flavored Markdown table.
 */
export function serializeTableToMarkdown(table: DrawableTableSegment): string {
  const numCols = table.colWidths.length;
  const nonEmptyRows = table.rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmptyRows.length === 0) return '';

  const escapeCell = (val: string) => val.replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim() || ' ';
  const padRow = (row: string[]) =>
    Array.from({ length: numCols }, (_, i) => escapeCell(row[i] || ''));

  const headerRow = padRow(nonEmptyRows[0]);
  const separator = Array.from({ length: numCols }, () => '---');
  const lines = [
    `| ${headerRow.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
  ];

  for (let i = 1; i < nonEmptyRows.length; i++) {
    lines.push(`| ${padRow(nonEmptyRows[i]).join(' | ')} |`);
  }

  return lines.join('\n');
}

/**
 * Serializes an entire AnswerSheetPage (or segments array) into clean Markdown.
 */
export function serializeAnswerPageToMarkdown(segments: SheetSegment[]): string {
  const chunks: string[] = [];

  for (const seg of segments) {
    if (seg.type === 'rich_text') {
      const md = richHtmlToMarkdown(seg.html);
      if (md) chunks.push(md);
    } else if (seg.type === 'table') {
      const md = serializeTableToMarkdown(seg);
      if (md) chunks.push(md);
    }
  }

  return chunks.join('\n\n').trim();
}

export function countAnswerWords(markdown: string): number {
  const plain = markdown
    .replace(/<\/?u>/gi, '')
    .replace(/[|*_`#-]+/g, ' ')
    .trim();
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}

/**
 * LocalStorage autosave helpers so switching between questions/sub-parts never loses work.
 */
export function saveDraftPageToStorage(questionId: string, segments: SheetSegment[]): void {
  if (typeof window === 'undefined' || !questionId) return;
  try {
    const payload: AnswerSheetPage = {
      questionId,
      segments,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}${questionId}`, JSON.stringify(payload));
  } catch {
    // Ignore quota / privacy mode errors cleanly
  }
}

export function loadDraftPageFromStorage(questionId: string): AnswerSheetPage | null {
  if (typeof window === 'undefined' || !questionId) return null;
  try {
    const raw = window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${questionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AnswerSheetPage>;
    if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) return null;
    return {
      questionId,
      segments: normalizeSheetSegments(parsed.segments as SheetSegment[]),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function hasSavedDraftForQuestion(questionId: string): boolean {
  const draft = loadDraftPageFromStorage(questionId);
  if (!draft) return false;
  return serializeAnswerPageToMarkdown(draft.segments).length > 0;
}

/**
 * Reconstructs segments cleanly when loading an older or newer vault payload back onto the canvas.
 */
export function hydrateSegmentsFromVaultPayload(
  canvasBlocks?: Array<Record<string, unknown>>,
  typedAnswer?: string,
): SheetSegment[] {
  if (Array.isArray(canvasBlocks) && canvasBlocks.length > 0) {
    const first = canvasBlocks[0];
    if (first && (first.type === 'rich_text' || first.type === 'table')) {
      return normalizeSheetSegments(canvasBlocks as unknown as SheetSegment[]);
    }
  }
  if (typedAnswer && typedAnswer.trim()) {
    const safeHtml = typedAnswer
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\n/g, '<br>');
    return [createRichTextSegment(safeHtml)];
  }
  return [createRichTextSegment('')];
}
