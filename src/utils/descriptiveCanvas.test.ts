import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTableCellOnTab,
  createBlankTable,
  createRichTextSegment,
  insertTableIntoSegments,
  resizeTableColumn,
  resizeTableRow,
  richHtmlToMarkdown,
  serializeAnswerPageToMarkdown,
  splitTableColumnAtFraction,
  splitTableRowAtFraction,
} from './descriptiveCanvas';

test('Ctrl+Drag outer box can be split edge-to-edge into columns and rows with adjustable sizes', () => {
  let tbl = createBlankTable(1, 1);
  assert.equal(tbl.rows.length, 1);
  assert.equal(tbl.colWidths.length, 1);

  // Draw vertical divider at 40% from left edge -> splits into 2 columns (40% / 60%)
  tbl = splitTableColumnAtFraction(tbl, 0.4);
  assert.equal(tbl.colWidths.length, 2);
  assert.ok(Math.abs(tbl.colWidths[0] - 40) < 0.5);
  assert.ok(Math.abs(tbl.colWidths[1] - 60) < 0.5);

  // Draw horizontal divider at 50% from top edge -> splits into 2 rows
  tbl = splitTableRowAtFraction(tbl, 0.5);
  assert.equal(tbl.rows.length, 2);
  assert.equal(tbl.rows[0].length, 2);
  assert.equal(tbl.rows[1].length, 2);

  // Resize column width and row height
  tbl = resizeTableColumn(tbl, 0, 10);
  assert.ok(Math.abs(tbl.colWidths[0] - 50) < 0.5);
  assert.ok(Math.abs(tbl.colWidths[1] - 50) < 0.5);

  tbl = resizeTableRow(tbl, 0, 68);
  assert.equal(tbl.rowHeights[0], 68);
});

test('Tab navigation moves cell-by-cell and auto-appends a new row at the final cell', () => {
  const tbl = createBlankTable(2, 2);
  // (0,0) -> (0,1)
  let nav = advanceTableCellOnTab(tbl, 0, 0, false);
  assert.equal(nav.nextRow, 0);
  assert.equal(nav.nextCol, 1);
  assert.equal(nav.addedRow, false);

  // (0,1) -> (1,0)
  nav = advanceTableCellOnTab(tbl, 0, 1, false);
  assert.equal(nav.nextRow, 1);
  assert.equal(nav.nextCol, 0);
  assert.equal(nav.addedRow, false);

  // Last cell (1,1) -> auto-appends row 2 and focuses (2,0)
  nav = advanceTableCellOnTab(tbl, 1, 1, false);
  assert.equal(nav.addedRow, true);
  assert.equal(nav.nextTable.rows.length, 3);
  assert.equal(nav.nextRow, 2);
  assert.equal(nav.nextCol, 0);

  // Shift+Tab from (2,0) -> (1,1)
  const back = advanceTableCellOnTab(nav.nextTable, 2, 0, true);
  assert.equal(back.nextRow, 1);
  assert.equal(back.nextCol, 1);
});

test('richHtmlToMarkdown & serializeAnswerPageToMarkdown output clean Markdown with bold, underline, and GFM tables', () => {
  const md = richHtmlToMarkdown(
    '<b>W.N. 1:</b> <u>Purchase Consideration</u><br>Deferred cash is <i>discounted</i> @ 10%.',
  );
  assert.equal(md, '**W.N. 1:** <u>Purchase Consideration</u>\nDeferred cash is *discounted* @ 10%.');

  const tbl = createBlankTable(2, 2);
  tbl.rows = [
    ['Particulars', 'Amount (₹ in lakhs)'],
    ['Immediate Cash', '400.00'],
  ];

  const segments = insertTableIntoSegments(
    [createRichTextSegment('<b>Solution:</b>')],
    tbl,
    0,
  );
  const fullMd = serializeAnswerPageToMarkdown(segments);
  assert.ok(fullMd.includes('**Solution:**'));
  assert.ok(fullMd.includes('| Particulars | Amount (₹ in lakhs) |'));
  assert.ok(fullMd.includes('| --- | --- |'));
  assert.ok(fullMd.includes('| Immediate Cash | 400.00 |'));
});
